/** OpenAPI 3.1 document generated from the route table and zod schemas: the reference can't drift. */
import { z } from 'zod';
import { ROUTES, type ApiRoute } from './routes.js';
import { ERROR_CODES } from './errors.js';
import { errorResource, listOf, MAX_PAGE, MAX_UPLOAD_ROWS } from './schemas.js';
import type { Versioning } from './versions.js';

type Json = Record<string, unknown>;

function schemaOf(s: z.ZodType, io: 'input' | 'output'): Json {
  const j = z.toJSONSchema(s, { io, unrepresentable: 'any' }) as Json;
  delete j.$schema;
  return j;
}

const RESOURCE_TITLES: Record<string, string> = {
  sku: 'Sku', measure: 'Measure', schedule: 'Schedule', schedule_line: 'ScheduleLine', drift_item: 'DriftItem',
  feed_update: 'FeedUpdate', summary: 'Summary', import_result: 'ImportResult', deleted_sku: 'DeletedSku',
};

export const openApiPath = (r: ApiRoute) => `/api/v1${r.path.replace(/:(\w+)/g, '{$1}')}`;

function parameters(r: ApiRoute): Json[] {
  const out: Json[] = [];
  for (const [where, obj] of [['path', r.params], ['query', r.query]] as const) {
    if (!obj) continue;
    for (const [name, s] of Object.entries(obj.shape)) {
      const schema = schemaOf(s as z.ZodType, 'output');
      const optional = (s as z.ZodType).safeParse(undefined).success;
      out.push({ name, in: where, required: where === 'path' || !optional, description: schema.description, schema: { ...schema, description: undefined } });
    }
  }
  out.push({
    name: 'Passline-Version', in: 'header', required: false,
    description: 'API version for this request. Defaults to the version the API key is pinned to.', schema: { type: 'string', example: '2026-12-16' },
  });
  if (r.method !== 'GET')
    out.push({
      name: 'Idempotency-Key', in: 'header', required: false,
      description: 'A unique value per operation (such as a UUID). Retrying with the same key and request returns the original result instead of repeating the change. Remembered for 24 hours.',
      schema: { type: 'string', minLength: 8, maxLength: 255 },
    });
  return out;
}

export function buildOpenApi(versions: Versioning, origin: string) {
  const paths: Record<string, Json> = {};
  const schemas: Record<string, Json> = { Error: schemaOf(errorResource, 'output') };
  for (const r of ROUTES) {
    const title = RESOURCE_TITLES[r.resource]!;
    schemas[title] ??= schemaOf(r.schema, 'output');
    const ref = { $ref: `#/components/schemas/${title}` };
    const ok = r.list ? { ...schemaOf(listOf(z.any()), 'output'), properties: { ...(schemaOf(listOf(z.any()), 'output').properties as Json), data: { type: 'array', items: ref } } } : ref;
    const errorCodes = [400, 401, ...(r.scope === 'write' ? [403] : []), 404, ...(r.body || r.csvBody ? [413, 415, 422] : []), 429, 500];
    const op: Json = {
      operationId: r.operationId,
      tags: [r.tag],
      summary: r.summary,
      description: r.description,
      'x-access': r.scope === 'write' ? 'read and write key' : 'any key',
      parameters: parameters(r),
      responses: {
        [String(r.status ?? 200)]: { description: 'Success', content: { 'application/json': { schema: ok } } },
        ...Object.fromEntries(errorCodes.map((c) => [String(c), { $ref: '#/components/responses/Error' }])),
      },
    };
    if (r.csvBody) op.requestBody = { required: true, content: { 'text/csv': { schema: { type: 'string', example: 'sku,description,hts,origin,unit value,unit price,annual units\nFB-HX-0516,"Hex bolt, box of 100",7318.15.2065,CN,6.40,18.90,4200\n' } } } };
    else if (r.body) op.requestBody = { required: r.method === 'POST' && r.path.endsWith('/batch'), content: { 'application/json': { schema: schemaOf(r.body, 'input') } } };
    (paths[openApiPath(r)] ??= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Passline API',
      version: versions.latest,
      description: [
        'Upload your catalog, and pull surcharges, drift and rate changes into your ERP, e-commerce or BI tools.',
        `Authenticate with an API key: "Authorization: Bearer pl_live_…". Lists are cursor-paginated (up to ${MAX_PAGE} items a page). Uploads take up to ${MAX_UPLOAD_ROWS} SKUs as JSON or 25,000 as CSV.`,
        'Every error has a stable code, a message and a fix. Guide: /docs/api.',
      ].join('\n\n'),
    },
    servers: [{ url: origin }],
    security: [{ apiKey: [] }],
    tags: [
      { name: 'SKUs', description: 'Your catalog and how each SKU is priced.' },
      { name: 'Measures', description: 'Tariff measures in your workspace.' },
      { name: 'Schedules', description: 'Published surcharge schedules and their lines.' },
      { name: 'Drift', description: 'Where live surcharges no longer match today’s measures.' },
      { name: 'Rate feed', description: 'Rate changes waiting for review.' },
    ],
    paths,
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'An API key from Settings › API keys.' } },
      schemas,
      responses: {
        Error: {
          description: 'A structured error. Branch on error.code; see the guide for every code.',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
        },
      },
    },
    'x-error-codes': Object.fromEntries(Object.entries(ERROR_CODES).map(([k, v]) => [k, { status: v.status, type: v.type, summary: v.summary }])),
    'x-changelog': versions.changelog(),
  };
}
