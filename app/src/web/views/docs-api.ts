/**
 * API documentation: a guide (concepts, errors, limits, recipes) and an interactive reference.
 * The changelog, error table and endpoint reference are generated from the code (versions.ts,
 * errors.ts, routes.ts), so they can't disagree with what the API does.
 */
import { z } from 'zod';
import { html, raw, type SafeHtml } from '../html.js';
import type { DocArticle } from './docs-content.js';
import { ROUTES, type ApiRoute } from '../../api/routes.js';
import { ERROR_CODES } from '../../api/errors.js';
import { API_VERSIONS } from '../../api/versions.js';
import { DEFAULT_LIMITS, API_TIMEOUT_MS, IDEMPOTENCY_TTL_MS } from '../../api/plugin.js';
import { MAX_PAGE, DEFAULT_PAGE, MAX_UPLOAD_ROWS } from '../../api/schemas.js';
import { EXAMPLE_SKU, EXAMPLE_LIST, EXAMPLE_UPLOAD, EXAMPLE_IMPORT_RESULT, EXAMPLE_ERROR } from '../../api/examples.js';
import { MAX_IMPORT_ROWS } from '../../domain/csv.js';

const note = (body: SafeHtml | string) => html`<aside class="callout"><p class="callout-label">Note</p><div>${body}</div></aside>`;
const warn = (body: SafeHtml | string) => html`<aside class="callout callout-warn"><p class="callout-label">Important</p><div>${body}</div></aside>`;
const code = (s: string) => html`<pre class="code" tabindex="0"><code>${s}</code></pre>`;
const json = (o: unknown) => code(JSON.stringify(o, null, 2));
const c = (s: string) => html`<code>${s}</code>`;
const anchor = (code: string) => `error-${code.replace(/_/g, '-')}`;
const perMin = (l: { max: number; windowMs: number }) => `${l.max} per ${l.windowMs / 60000 === 1 ? 'minute' : `${l.windowMs / 60000} minutes`}`;
const BASE = 'https://app.passline.example';

const guide: DocArticle = {
  slug: 'api',
  group: 'Developers',
  title: 'API guide',
  summary: 'Connect your ERP, e-commerce or BI tools: authentication, versioning, pagination, errors, safe retries, limits and recipes.',
  sections: [
    {
      id: 'overview',
      title: 'What the API does',
      body: html`<p>The Passline API lets your systems do what you do in the app, on a schedule and without copy and paste:</p>
<ul>
  <li><strong>Upload your catalog</strong> from your ERP as JSON or the same CSV you import today, with a dry run that previews the effect on surcharges before saving.</li>
  <li><strong>Pull live surcharges</strong> into invoicing or your storefront, with the measures behind each one.</li>
  <li><strong>Watch drift and rate changes</strong>: which SKUs are over- or under-charging, and which rate feed updates are waiting.</li>
</ul>
<p>Every endpoint is under ${c('/api/v1')} on your Passline address and speaks JSON over HTTPS. The <a href="/docs/api-reference">API reference</a> lists every endpoint and lets you send real requests from the page.</p>
${code(`curl ${BASE}/api/v1/schedules/live/lines?limit=2 \\\n  -H "Authorization: Bearer pl_live_…"`)}`,
    },
    {
      id: 'authentication',
      title: 'Authentication and keys',
      body: html`<p>Create keys in <strong>API</strong> in the top navigation of the app. Each key belongs to one workspace and has one of two access levels:</p>
<ul>
  <li><strong>Read only</strong>: list and get SKUs, measures, schedules, drift and rate feed updates. Use it for BI and reporting.</li>
  <li><strong>Read and write</strong>: also upload and delete SKUs, and accept or ignore rate feed updates.</li>
</ul>
<p>Send the key as a bearer token: ${c('Authorization: Bearer pl_live_…')}. Tools that only support HTTP Basic can send the key as the username with an empty password (${c('curl -u pl_live_…:')}).</p>
${warn(html`<p>The full key is shown once, when you create it. Keep it in your integration’s secret store, never in browser code, a public repository or a URL. If a key leaks, revoke it on the API page; requests with it fail straight away with ${c('api_key_revoked')}.</p>`)}
<p>Keys never expire on their own. Create one key per integration and name it after the system that uses it, so you can revoke one without breaking the others.</p>`,
    },
    {
      id: 'versioning',
      title: 'Versions and the changelog',
      body: html`<p>Passline never breaks an integration that is already running. Every key is pinned to the API version that was current when it was created, and keeps getting that version’s request and response shapes, even after newer versions ship.</p>
<ul>
  <li>Responses carry the version they used in the ${c('Passline-Version')} header.</li>
  <li>To try a newer version before switching, send ${c('Passline-Version: <date>')} on individual requests. To switch for good, create a new key.</li>
  <li>Adding endpoints, optional parameters or response fields doesn’t create a new version, so ignore fields you don’t recognise. Renaming or removing anything, changing a type or meaning, or adding a required parameter always does.</li>
</ul>
<div class="table-scroll"><table class="doc-table"><thead><tr><th scope="col">Version</th><th scope="col">Changes</th></tr></thead>
<tbody>${API_VERSIONS.changelog().map((v) => html`<tr><td class="mono">${v.version}</td><td>${v.description}</td></tr>`)}</tbody></table></div>`,
    },
    {
      id: 'pagination',
      title: 'Pagination',
      body: html`<p>Every list endpoint returns the same envelope and pages with a cursor:</p>
${json({ ...EXAMPLE_LIST, data: ['…'] })}
<p>Ask for up to ${MAX_PAGE} items with ${c('limit')} (default ${DEFAULT_PAGE}). While ${c('has_more')} is true, pass ${c('next_cursor')} back as ${c('cursor')} to get the next page. Cursors point at the last item returned, not at a page number, so SKUs added or removed while you page are never skipped or repeated.</p>
${code(`cursor=""\nwhile :; do\n  page=$(curl -s "${BASE}/api/v1/skus?limit=500&cursor=$cursor" -H "Authorization: Bearer $KEY")\n  echo "$page" | jq -c '.data[]'\n  [ "$(echo "$page" | jq .has_more)" = "true" ] || break\n  cursor=$(echo "$page" | jq -r .next_cursor)\ndone`)}
<p>The drift list is calculated, so it can’t be paged by key. If your catalog, measures or schedule change while you are paging through it, the next page returns ${c('cursor_expired')}; start again from the first page.</p>`,
    },
    {
      id: 'errors',
      title: 'Errors',
      body: html`<p>Failures return an HTTP status and a JSON body that says what went wrong and how to fix it:</p>
${json(EXAMPLE_ERROR)}
<ul>
  <li>${c('code')} is stable: branch on it in your code. ${c('message')} is for people and may be reworded.</li>
  <li>${c('fix')} says what to change. ${c('param')} names the first bad parameter; ${c('errors')} lists all of them, such as every invalid row of an upload.</li>
  <li>${c('request_id')} identifies the request in your API request log and for support. It is also in the ${c('request-id')} header of every response.</li>
</ul>
<div class="table-scroll"><table class="doc-table"><thead><tr><th scope="col">Code</th><th scope="col">Status</th><th scope="col">Meaning and fix</th></tr></thead>
<tbody>${Object.entries(ERROR_CODES).map(
        ([k, v]) => html`<tr id="${anchor(k)}"><td class="mono">${k}</td><td class="num">${v.status}</td><td>${v.summary} ${v.fix}</td></tr>`,
      )}</tbody></table></div>`,
    },
    {
      id: 'retries',
      title: 'Safe retries and idempotency',
      body: html`<p>Networks fail. Retry when a request times out, or returns ${c('429')}, ${c('500')} or ${c('503')}, waiting longer each time (for example 1, 2, 4 and 8 seconds, plus a little randomness). Don’t retry other ${c('4xx')} errors unchanged: they fail the same way until you apply the ${c('fix')}.</p>
<p>GET requests are always safe to repeat. To make a POST or DELETE safe to repeat, send an ${c('Idempotency-Key')} header with a value that is unique to the operation, such as a UUID you generate once and reuse for every retry of it:</p>
${code(`curl ${BASE}/api/v1/skus/batch \\\n  -H "Authorization: Bearer $KEY" \\\n  -H "Idempotency-Key: 6f1c2f0e-1b7c-4c39-9a53-1f2c4e8e7d10" \\\n  -H "Content-Type: application/json" \\\n  --data @upload.json`)}
<ul>
  <li>The first request runs normally. Repeating it with the same key within ${IDEMPOTENCY_TTL_MS / 3600_000} hours returns the original response, with ${c('Idempotent-Replayed: true')}, and changes nothing.</li>
  <li>Reusing the key for a different request (another body, path or version) fails with ${c('idempotency_key_reused')}, so a bug can’t silently apply the wrong change.</li>
  <li>Results of client errors are remembered too; server errors and rate limits are not, so retrying those really retries.</li>
</ul>`,
    },
    {
      id: 'limits',
      title: 'Rate limits, sizes and timeouts',
      body: html`<div class="table-scroll"><table class="doc-table"><thead><tr><th scope="col">Limit</th><th scope="col">Value</th></tr></thead><tbody>
<tr><td>Requests per key</td><td>${perMin(DEFAULT_LIMITS.requests)}</td></tr>
<tr><td>Write requests per key (POST, DELETE)</td><td>${perMin(DEFAULT_LIMITS.writes)}</td></tr>
<tr><td>Failed authentications per IP address</td><td>${perMin(DEFAULT_LIMITS.authFailures)}</td></tr>
<tr><td>Items per page</td><td>${MAX_PAGE}</td></tr>
<tr><td>SKUs per JSON upload</td><td>${MAX_UPLOAD_ROWS.toLocaleString('en-US')}</td></tr>
<tr><td>Rows per CSV upload</td><td>${MAX_IMPORT_ROWS.toLocaleString('en-US')}</td></tr>
<tr><td>Request body</td><td>3 MB</td></tr>
<tr><td>Processing time per request</td><td>${API_TIMEOUT_MS / 1000} seconds, then ${c('request_timeout')}</td></tr>
<tr><td>Time to send a whole request</td><td>30 seconds, then the connection is closed</td></tr>
</tbody></table></div>
<p>Every response carries ${c('RateLimit-Limit')}, ${c('RateLimit-Remaining')} and ${c('RateLimit-Reset')} (seconds until the window resets). A ${c('429')} adds ${c('Retry-After')}. To sync a large catalog quickly, send fewer, bigger requests: one 5,000-SKU upload instead of 5,000 single-SKU requests.</p>`,
    },
    {
      id: 'uploading',
      title: 'Uploading your catalog',
      body: html`<p>${c('POST /api/v1/skus/batch')} creates or updates SKUs, matched by SKU code regardless of capitalisation. SKUs not in the upload are left alone; nothing is deleted. The whole upload is checked first, and if any row is invalid nothing is saved and every problem is listed with its position, like ${c('skus[3].hts')}.</p>
${json(EXAMPLE_UPLOAD)}
<p>Money is in whole cents (${c('640')} is $6.40), so there are no rounding surprises. With ${c('"dry_run": true')} nothing is saved, and the response shows exactly what would happen: what is created, which fields change, and how justified surcharges move.</p>
${json(EXAMPLE_IMPORT_RESULT)}
${note(html`<p>Already exporting a CSV for the website import? Send the same file to ${c('POST /api/v1/skus/import')} with ${c('Content-Type: text/csv')}. It applies the same column matching and checks, and reports bad rows by line number. Add ${c('?dry_run=true')} to preview.</p>`)}`,
    },
    {
      id: 'recipes',
      title: 'Recipes',
      body: html`<h3>Keep your ERP’s surcharges in step with Passline</h3>
<p>Each night, page through ${c('GET /api/v1/schedules/live/lines')} and write ${c('surcharge_cents')} onto each item. Check ${c('GET /api/v1/schedules/live')} first: if its ${c('version')} hasn’t changed since the last run, there is nothing to do.</p>
<h3>Incremental catalog sync</h3>
<p>Store the time each sync starts. Next time, call ${c('GET /api/v1/skus?updated_since=<that time>')} to get only the SKUs created or changed since, each with its current evaluation.</p>
<h3>Alert on margin leaks</h3>
<p>Call ${c('GET /api/v1/drift?status=under')} each morning and post the SKUs with the largest ${c('annual_impact_cents')} to your team chat. Pair it with ${c('GET /api/v1/feed/updates')} to see which rate changes are waiting for review.</p>
<h3>Price a new SKU before you list it</h3>
<p>Upload it with ${c('"dry_run": true')}: the result gives the justified surcharge for the SKU before it is added to your catalog.</p>`,
    },
  ],
};

// ── Reference ─────────────────────────────────────────────────────────────

interface ParamDoc {
  name: string;
  where: 'path' | 'query';
  type: string;
  required: boolean;
  description: string;
  example?: string;
}

function paramDocs(r: ApiRoute): ParamDoc[] {
  const out: ParamDoc[] = [];
  for (const [where, obj] of [['path', r.params], ['query', r.query]] as const) {
    if (!obj) continue;
    for (const [name, s] of Object.entries(obj.shape)) {
      const j = z.toJSONSchema(s as z.ZodType, { io: 'output', unrepresentable: 'any' }) as { type?: string; enum?: string[]; description?: string; default?: unknown };
      const required = where === 'path' || !(s as z.ZodType).safeParse(undefined).success;
      const type = j.enum ? j.enum.map((e) => `"${e}"`).join(' | ') : (j.type ?? 'string');
      out.push({ name, where, type, required, description: `${j.description ?? ''}${j.default !== undefined ? ` Default ${String(j.default)}.` : ''}`.trim() });
    }
  }
  return out;
}

const EXAMPLE_PARAM: Record<string, string> = { sku: 'FB-HX-0516', version: 'live', code: 'S301-CN-L4A' };

function bodyFieldDocs(): SafeHtml {
  const sku = z.toJSONSchema(ROUTES.find((r) => r.operationId === 'uploadSkus')!.body!, { io: 'input', unrepresentable: 'any' }) as unknown as {
    properties: { skus: { items: { properties: Record<string, { type?: string; description?: string }>; required?: string[] } } };
  };
  const item = sku.properties.skus.items;
  return html`<div class="table-scroll"><table class="doc-table"><thead><tr><th scope="col">Field of each SKU</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
<tbody>${Object.entries(item.properties).map(
    ([k, v]) => html`<tr><td class="mono">${k}${item.required?.includes(k) ? '' : html` <span class="muted">optional</span>`}</td><td class="mono">${v.type ?? ''}</td><td>${v.description ?? ''}</td></tr>`,
  )}</tbody></table></div>`;
}

function tryForm(r: ApiRoute, params: ParamDoc[]): SafeHtml {
  const id = r.operationId;
  const defaultBody = r.operationId === 'uploadSkus' ? JSON.stringify(EXAMPLE_UPLOAD, null, 2) : r.body ? '{}' : '';
  return html`<details class="try">
<summary>Try it</summary>
<form data-try data-method="${r.method}" data-path="/api/v1${r.path}" ${r.scope === 'write' ? raw('data-write') : ''} ${r.csvBody ? raw('data-csv') : ''}>
  ${params.map(
    (p) => html`<div class="field try-field"><label for="t-${id}-${p.name}">${p.name}${p.required ? '' : html` <span class="muted">optional</span>`}</label>
    <input id="t-${id}-${p.name}" name="${p.name}" data-in="${p.where}" value="${p.where === 'path' ? (EXAMPLE_PARAM[p.name] ?? '') : p.name === 'limit' ? '5' : ''}" autocomplete="off" spellcheck="false" ${p.required ? raw('required') : ''}></div>`,
  )}
  ${r.body || r.csvBody
    ? html`<div class="field"><label for="t-${id}-body">Body (${r.csvBody ? 'CSV' : 'JSON'})</label><textarea id="t-${id}-body" name="__body" rows="${r.csvBody ? 5 : 8}" class="mono" spellcheck="false">${r.csvBody ? 'sku,description,hts,origin,unit value,unit price,annual units\nFB-HX-0625,"Hex bolt, box of 25",7318.15.2065,CN,9.00,24.50,1200\n' : defaultBody}</textarea></div>`
    : ''}
  ${r.method !== 'GET' ? html`<div class="field try-field"><label for="t-${id}-idem">Idempotency-Key <span class="muted">optional</span></label><input id="t-${id}-idem" name="__idem" autocomplete="off" spellcheck="false"></div>` : ''}
  <div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Send Request</button>${r.scope === 'write' ? html`<span class="small muted">Changes data in your workspace unless it is a dry run.</span>` : ''}</div>
  <div class="try-out" aria-live="polite" hidden><p class="small try-status"></p><pre class="code try-body" tabindex="0"></pre><p class="small muted">As curl:</p><pre class="code try-curl" tabindex="0"></pre></div>
</form>
</details>`;
}

function endpointSection(r: ApiRoute) {
  const params = paramDocs(r);
  return {
    id: r.operationId.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
    title: r.summary,
    body: html`<p class="endpoint"><span class="method method-${r.method.toLowerCase()}">${r.method}</span> <code>/api/v1${r.path.replace(/:(\w+)/g, '{$1}')}</code> <span class="muted small">${r.scope === 'write' ? 'Read and write key' : 'Any key'}</span></p>
<p>${r.description.split('`').map((part, i) => (i % 2 ? c(part) : part))}</p>
${params.length
  ? html`<div class="table-scroll"><table class="doc-table"><thead><tr><th scope="col">Parameter</th><th scope="col">In</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
<tbody>${params.map((p) => html`<tr><td class="mono">${p.name}${p.required ? '' : html` <span class="muted">optional</span>`}</td><td>${p.where}</td><td class="mono">${p.type}</td><td>${p.description}</td></tr>`)}</tbody></table></div>`
  : ''}
${r.operationId === 'uploadSkus' ? bodyFieldDocs() : ''}
<p class="small muted">Returns ${r.list ? html`a list of ${c(r.resource)} objects` : html`a ${c(r.resource)} object`}.${r.method !== 'GET' ? html` Accepts ${c('Idempotency-Key')}.` : ''}</p>
${r.operationId === 'getSku' ? json(EXAMPLE_SKU) : ''}
${tryForm(r, params)}`,
  };
}

const reference: DocArticle = {
  slug: 'api-reference',
  group: 'Developers',
  title: 'API reference',
  summary: 'Every endpoint with its parameters and response, and a console to send real requests with your API key.',
  sections: [
    {
      id: 'console',
      title: 'Using this page',
      body: html`<p>Paste an API key below to send real requests from this page. The key stays in this browser tab: it is sent only to Passline with each request and is forgotten when you close or reload the page. Use a read-only key unless you mean to change data.</p>
<div class="field api-key-field"><label for="api-key">API key</label><input id="api-key" type="password" autocomplete="off" spellcheck="false" placeholder="pl_live_…"></div>
<p class="small">The machine-readable OpenAPI 3.1 description is at <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>; import it into Postman, Insomnia or a code generator. Concepts such as errors and pagination are in the <a href="/docs/api">API guide</a>.</p>`,
    },
    ...ROUTES.map(endpointSection),
  ],
};

export const API_DOCS: DocArticle[] = [guide, reference];
