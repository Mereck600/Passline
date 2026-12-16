/**
 * Public API v1 pipeline. For every request, in order:
 *   1. authenticate the API key (Bearer, or HTTP Basic with the key as username); session cookies are ignored
 *   2. rate limits: per key for all requests, a tighter one for writes, per IP for failed authentication
 *   3. access: read-only keys can't call write endpoints
 *   4. version: Passline-Version header, else the key's pinned version
 *   5. idempotency: a repeated Idempotency-Key replays the stored response; a reused key with a different request is refused
 *   6. translate the request body from the client's version to canonical, then validate (unknown parameters are errors)
 *   7. run the handler under a time limit
 *   8. translate the canonical response to the client's version
 * Failures at any step become a structured JSON error (errors.ts). Every request is logged for the
 * workspace's API request log, with its request id.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { performance } from 'node:perf_hooks';
import { ROUTES, type ApiRoute } from './routes.js';
import { ApiError, errorPayload, type FieldError } from './errors.js';
import { WindowLimiter, type Limit } from './ratelimit.js';
import type { Versioning } from './versions.js';
import { buildOpenApi } from './openapi.js';
import { sha256 } from '../auth/auth.js';
import type { ApiKey } from '../repo/repo.js';

export interface ApiOptions {
  limits?: { requests?: Limit; writes?: Limit; authFailures?: Limit };
  /** Per-request time limit for handlers, in ms. */
  timeoutMs?: number;
  /** How long idempotency keys are remembered, in ms. */
  idempotencyTtlMs?: number;
}

export const DEFAULT_LIMITS = {
  requests: { max: 300, windowMs: 60_000 },
  writes: { max: 60, windowMs: 60_000 },
  authFailures: { max: 20, windowMs: 60_000 },
};
export const API_TIMEOUT_MS = 10_000;
export const IDEMPOTENCY_TTL_MS = 24 * 3600_000;

const NO_QUERY = z.object({}).strict();
const NO_PARAMS = z.object({}).strict();

const originOf = (req: FastifyRequest) => `${(req.headers['x-forwarded-proto'] as string) || req.protocol}://${req.headers.host}`;

function fmtPath(path: PropertyKey[]): string {
  return path.reduce<string>((s, p) => (typeof p === 'number' ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)), '');
}

function fromZod(err: z.ZodError, where: 'query' | 'body' | 'path', prefix = ''): ApiError {
  const unknown = err.issues.find((i) => i.code === 'unrecognized_keys') as (z.core.$ZodIssue & { keys?: string[] }) | undefined;
  if (unknown) {
    const keys = unknown.keys ?? [];
    const at = fmtPath(unknown.path);
    const names = keys.map((k) => (at ? `${at}.${k}` : k));
    return new ApiError('parameter_unknown', `Unknown ${where} parameter${names.length === 1 ? '' : 's'}: ${names.join(', ')}.`, { param: names[0] });
  }
  const errors: FieldError[] = err.issues.slice(0, 100).map((i) => {
    const param = prefix + fmtPath(i.path) || where;
    let message = i.message;
    if (/_cents$/.test(param) && i.code === 'invalid_type') message += ' (send whole cents as a number, like 640 for $6.40)';
    return { param, message };
  });
  const rowLevel = where === 'body' && errors.every((e) => /^skus\[\d+\]/.test(e.param));
  const first = errors[0]!;
  const summary = errors.length === 1 ? `${first.param}: ${first.message}.` : `${err.issues.length} parameters are invalid; the first is ${first.param}: ${first.message}.`;
  return rowLevel
    ? (() => {
        const n = new Set(errors.map((e) => e.param.split(']')[0])).size;
        return new ApiError('import_invalid', `${n} uploaded ${n === 1 ? 'row is' : 'rows are'} invalid. Nothing was saved. ${summary}`, { param: first.param, errors });
      })()
    : new ApiError('parameter_invalid', summary, { param: first.param, errors });
}

function fromFastify(err: Error & { code?: string; statusCode?: number }): ApiError {
  if (err instanceof ApiError) return err;
  if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || err.statusCode === 413) return new ApiError('body_too_large');
  if (err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || err.statusCode === 415)
    return new ApiError('unsupported_media_type', `Content-Type is not accepted here.`);
  if (err.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') return new ApiError('body_invalid_json', 'The body is empty but Content-Type says JSON.', { fix: 'Send a JSON object, or omit the Content-Type header when there is no body.' });
  if (err instanceof SyntaxError || err.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || (err.statusCode === 400 && /JSON/i.test(err.message)))
    return new ApiError('body_invalid_json', /position \d+/i.test(err.message) ? `The body is not valid JSON (${/position \d+.*/i.exec(err.message)![0].slice(0, 60)}).` : 'The body is not valid JSON.');
  return new ApiError('internal_error');
}

export async function apiPlugin(app: FastifyInstance, opts: ApiOptions) {
  const versions: Versioning = app.apiVersions;
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const perKey = new WindowLimiter(limits.requests);
  const perKeyWrites = new WindowLimiter(limits.writes);
  const authFailures = new WindowLimiter(limits.authFailures);
  const timeoutMs = opts.timeoutMs ?? API_TIMEOUT_MS;
  const ttl = opts.idempotencyTtlMs ?? IDEMPOTENCY_TTL_MS;

  app.addContentTypeParser(['text/csv', 'text/plain'], { parseAs: 'string' }, (_req, body, done) => done(null, body));
  app.addHook('onRequest', async (req, reply) => {
    reply.header('request-id', req.id).header('cache-control', 'no-store');
  });

  app.get('/openapi.json', async (req, reply) =>
    reply.header('cache-control', 'public, max-age=300').type('application/json').send(buildOpenApi(versions, originOf(req))),
  );

  const send = (req: FastifyRequest, reply: FastifyReply, err: ApiError) => {
    for (const [k, v] of Object.entries(err.extra.headers ?? {})) reply.header(k, v);
    return reply.code(err.status).type('application/json').send(errorPayload(err, req.id, originOf(req)));
  };

  app.setNotFoundHandler((req, reply) =>
    send(req, reply, new ApiError('route_not_found', `No endpoint for ${req.method} ${req.url.split('?')[0]}.`)),
  );
  app.setErrorHandler((err, req, reply) => {
    const e = fromFastify(err as Error);
    if (e.code === 'internal_error') req.log.error({ err, reqId: req.id }, 'api error');
    return send(req, reply, e);
  });

  function authenticate(req: FastifyRequest): ApiKey {
    const ip = req.ip;
    const blocked = () =>
      new ApiError('rate_limited', 'Too many failed authentication attempts from this address.', {
        headers: { 'retry-after': String(Math.ceil(limits.authFailures.windowMs / 1000)) },
        fix: 'Check the API key, then wait for the Retry-After seconds before trying again.',
      });
    const fail = (e: ApiError) => {
      if (!authFailures.take(ip).allowed) return blocked();
      return e;
    };
    const h = req.headers.authorization;
    if (!h) throw fail(new ApiError('authentication_required'));
    let token = '';
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(h);
    const basic = /^Basic\s+(\S+)\s*$/i.exec(h);
    if (bearer) token = bearer[1]!;
    else if (basic) token = Buffer.from(basic[1]!, 'base64').toString('utf8').split(':')[0] ?? '';
    else throw fail(new ApiError('authentication_required', 'The Authorization header must use the Bearer scheme.'));
    const key = /^pl_live_[\w-]{20,64}$/.test(token) ? app.repo.apiKeyByToken(token) : undefined;
    if (!key) throw fail(new ApiError('api_key_invalid', `The API key ${token.slice(0, 12)}… is not recognised.`));
    if (key.revoked_at) throw fail(new ApiError('api_key_revoked', `The API key "${key.name}" was revoked on ${key.revoked_at.slice(0, 10)}.`));
    return key;
  }

  async function withTimeout<T>(fn: () => T): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ApiError('request_timeout', `The request took longer than ${timeoutMs / 1000} seconds.`)), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function run(r: ApiRoute, req: FastifyRequest, reply: FastifyReply) {
    const t0 = performance.now();
    let key: ApiKey | null = null;
    let idem: { key: string; hash: string } | null = null;
    let status = 200;
    let errorCode = '';
    let payload: unknown;
    try {
      key = authenticate(req);
      const rl = perKey.take(`k${key.id}`);
      reply.header('ratelimit-limit', String(limits.requests.max)).header('ratelimit-remaining', String(rl.remaining)).header('ratelimit-reset', String(rl.resetSeconds));
      const window = `${limits.requests.windowMs / 1000} seconds`;
      if (!rl.allowed) throw new ApiError('rate_limited', `This key made more than ${limits.requests.max} requests in ${window}.`, { headers: { 'retry-after': String(rl.resetSeconds) } });
      if (r.method !== 'GET') {
        const wl = perKeyWrites.take(`k${key.id}`);
        if (!wl.allowed)
          throw new ApiError('rate_limited', `This key made more than ${limits.writes.max} write requests in ${limits.writes.windowMs / 1000} seconds.`, {
            headers: { 'retry-after': String(wl.resetSeconds) },
            fix: 'Wait for the Retry-After seconds. Batch SKU changes into one upload of up to 5,000 rows instead of one request per SKU.',
          });
      }
      app.repo.touchApiKey(key.id);
      if (r.scope === 'write' && key.scope !== 'write')
        throw new ApiError('permission_denied', `The key "${key.name}" is read-only and ${r.method} ${r.path} changes data.`);

      const hv = req.headers['passline-version'];
      const version = typeof hv === 'string' && hv.trim() ? hv.trim() : key.version;
      if (!versions.isKnown(version))
        throw new ApiError('version_unknown', `Passline-Version "${version.slice(0, 40)}" does not exist. Supported versions: ${versions.versions.join(', ')}.`);
      reply.header('passline-version', version);

      if (r.method !== 'GET') {
        const ik = req.headers['idempotency-key'];
        if (ik !== undefined) {
          if (typeof ik !== 'string' || !/^[\x21-\x7e]{8,255}$/.test(ik)) throw new ApiError('idempotency_key_invalid');
          const hash = sha256(JSON.stringify([r.method, req.url, version, req.body ?? null]));
          idem = { key: ik, hash };
          const prev = app.repo.idempotencyGet(key.id, ik);
          if (prev && prev.created_ms > Date.now() - ttl) {
            if (prev.request_hash !== hash) {
              idem = null; // never overwrite the original result
              throw new ApiError('idempotency_key_reused', `Idempotency-Key "${ik.slice(0, 40)}" was first used with a different request.`);
            }
            reply.header('idempotent-replayed', 'true');
            status = prev.status;
            payload = JSON.parse(prev.body);
            idem = null;
            return reply.code(status).type('application/json').send(payload);
          }
        }
      }

      const params = (r.params ?? NO_PARAMS).safeParse(req.params ?? {});
      if (!params.success) throw fromZod(params.error, 'path');
      const query = (r.query ?? NO_QUERY).safeParse(req.query ?? {});
      if (!query.success) throw fromZod(query.error, 'query');

      let body: unknown = undefined;
      const ctype = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (r.csvBody) {
        if (ctype !== 'text/csv' && ctype !== 'text/plain')
          throw new ApiError('unsupported_media_type', `Send the CSV with "Content-Type: text/csv" (got "${ctype || 'none'}").`);
        body = req.body;
      } else if (r.body) {
        const raw = req.body;
        if (raw !== undefined && raw !== null && ctype !== 'application/json')
          throw new ApiError('unsupported_media_type', `Send JSON with "Content-Type: application/json" (got "${ctype || 'none'}").`);
        const translated = r.request ? versions.fromVersion(r.request, (raw ?? {}) as Record<string, unknown>, version) : (raw ?? {});
        const parsed = r.body.safeParse(translated);
        if (!parsed.success) throw fromZod(parsed.error, 'body');
        body = parsed.data;
      } else if (req.body !== undefined && req.body !== null && !(typeof req.body === 'string' && req.body === '')) {
        throw new ApiError('parameter_unknown', `${r.method} ${r.path} takes no request body.`, { fix: 'Remove the body; pass options as query parameters.' });
      }

      const org = app.repo.org(key.org_id)!;
      const result = (await withTimeout(() =>
        r.handler({ app, org, key: key!, query: query.data, params: params.data, body, today: app.today(), origin: originOf(req) }),
      )) as Record<string, unknown>;
      payload = r.list
        ? { ...result, data: (result.data as Record<string, unknown>[]).map((i) => versions.toVersion(r.resource, i, version)) }
        : versions.toVersion(r.resource, result, version);
      status = r.status ?? 200;
      if (idem) app.repo.idempotencyPut(key.id, idem.key, idem.hash, status, JSON.stringify(payload));
      return reply.code(status).type('application/json').send(payload);
    } catch (e) {
      const err = e instanceof ApiError ? e : fromFastify(e as Error);
      if (err.code === 'internal_error') req.log.error({ err: e, reqId: req.id }, 'api handler error');
      status = err.status;
      errorCode = err.code;
      // Deterministic client errors are remembered too, so a retry gets the same answer.
      if (idem && key && status < 500 && status !== 429) app.repo.idempotencyPut(key.id, idem.key, idem.hash, status, JSON.stringify(errorPayload(err, req.id, originOf(req))));
      return send(req, reply, err);
    } finally {
      if (key)
        app.repo.logApiRequest({
          org_id: key.org_id,
          key_id: key.id,
          method: r.method,
          path: req.url.split('?')[0]!.slice(0, 200),
          status,
          duration_ms: Math.round(performance.now() - t0),
          request_id: req.id,
          error_code: errorCode,
        });
    }
  }

  for (const r of ROUTES) app.route({ method: r.method, url: r.path, handler: (req, reply) => run(r, req, reply) });
}
