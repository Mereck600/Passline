/**
 * Zod schemas for the public API, in the canonical (latest) version.
 * Request schemas validate input; resource schemas document responses (OpenAPI) and are checked
 * against real responses in tests, so the reference can't drift from the implementation.
 */
import { z } from 'zod';
import { normHts } from '../domain/engine.js';

export const MAX_PAGE = 500;
export const DEFAULT_PAGE = 100;
export const MAX_UPLOAD_ROWS = 5000;

const cents = (d: string) => z.number().int().describe(`${d} Integer US cents.`);
const isoDate = z.string().describe('Date, YYYY-MM-DD.');

// ── requests ───────────────────────────────────────────────────────────

export const listQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE).describe(`Items per page, 1 to ${MAX_PAGE}. Default ${DEFAULT_PAGE}.`),
    cursor: z.string().max(500).optional().describe('The next_cursor from the previous page. Omit for the first page.'),
  })
  .strict();

export const skuListQuery = listQuery
  .extend({
    updated_since: z
      .string()
      .refine((s) => !Number.isNaN(Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s)), 'must be an ISO 8601 date or date-time')
      .optional()
      .describe('Only SKUs created or changed at or after this time (UTC). Use it for incremental syncs.'),
  })
  .strict();

export const driftQuery = listQuery
  .extend({
    status: z.enum(['over', 'under', 'unpublished']).optional().describe('Only items with this status. Omit for all drifting SKUs.'),
  })
  .strict();

export const dryRunQuery = z
  .object({ dry_run: z.enum(['true', 'false']).default('false').describe('true to validate and preview without saving.') })
  .strict();

export const skuParam = z.object({ sku: z.string().min(1).max(64).describe('The SKU code. Case-insensitive; URL-encode it.') }).strict();
export const versionParam = z
  .object({ version: z.string().regex(/^(\d{1,9}|live)$/, 'must be a schedule version number or "live"').describe('Schedule version number, or "live" for the published schedule.') })
  .strict();
export const codeParam = z.object({ code: z.string().min(2).max(40).describe('Measure code, such as S301-CN-L4A.') }).strict();

export const skuInput = z
  .object({
    sku: z.string().trim().min(1, 'must not be empty').max(64).describe('Your item number. Matches existing SKUs case-insensitively.'),
    description: z.string().max(200).default('').describe('Shown on customer notices.'),
    hts: z
      .string()
      .refine((s) => /^[\d.\s]+$/.test(s) && normHts(s).length >= 6 && normHts(s).length <= 10, 'must have 6 to 10 digits, like "7318.15.2065"')
      .describe('HTS code, 6 to 10 digits. Dots and spaces are ignored.'),
    origin: z.string().regex(/^[A-Za-z]{2}$/, 'must be a two-letter ISO country code, like "CN"').describe('Country of origin, ISO 3166-1 alpha-2.'),
    unit_value_cents: z.number().int().min(0).max(1e10).describe('Customs value per unit, in cents.'),
    unit_price_cents: z.number().int().min(0).max(1e10).describe('Sell price per unit, in cents.'),
    annual_units: z.number().int().min(0).max(1e10).default(0).describe('Units sold per year. Drives the dollar estimates.'),
  })
  .strict();

export const skuUploadBody = z
  .object({
    skus: z.array(skuInput).min(1, 'must contain at least one SKU').max(MAX_UPLOAD_ROWS, `must contain at most ${MAX_UPLOAD_ROWS} SKUs; split larger uploads`),
    dry_run: z.boolean().default(false).describe('true to validate and preview the effect without saving anything.'),
  })
  .strict();

export const feedActionBody = z.object({}).strict();

// ── resources ──────────────────────────────────────────────────────────

const basisItem = z.object({
  code: z.string(),
  name: z.string(),
  authority: z.string(),
  rate_bp: z.number().int().describe('Rate in basis points: 2500 = 25%.'),
  duty_cents: cents('Duty per unit under this measure.'),
});

export const skuResource = z.object({
  object: z.literal('sku'),
  sku: z.string(),
  description: z.string(),
  hts: z.string().describe('HTS digits without dots.'),
  origin: z.string(),
  unit_value_cents: cents('Customs value per unit.'),
  unit_price_cents: cents('Sell price per unit.'),
  annual_units: z.number().int(),
  updated_at: z.string().describe('Last change, ISO 8601 UTC.'),
  evaluation: z
    .object({
      as_of: isoDate,
      duty_cents: cents('Additional duty per unit from the measures in force today.'),
      justified_surcharge_cents: cents('Surcharge today’s measures justify, at the workspace pass-through and rounding.'),
      live_surcharge_cents: z.number().int().nullable().describe('Surcharge on the published schedule, or null if nothing is published.'),
      drift_status: z.enum(['over', 'under', 'ok', 'unpublished']),
      drift_delta_cents: z.number().int().describe('Live minus justified, per unit.'),
      annual_impact_cents: z.number().int().describe('Delta × annual units.'),
      measures: z.array(basisItem),
      excluded: z.array(z.object({ code: z.string(), reason: z.string() })),
    })
    .describe('How Passline prices this SKU today.'),
});

export const measureResource = z.object({
  object: z.literal('measure'),
  code: z.string(),
  name: z.string(),
  authority: z.string(),
  rate_bp: z.number().int(),
  hts_prefixes: z.array(z.string()).describe('Empty means every HTS code.'),
  origins: z.array(z.string()).describe('["*"] means every origin.'),
  not_stacked_with: z.array(z.string()),
  effective_from: isoDate,
  effective_to: isoDate.nullable(),
  refundable: z.boolean(),
  source_url: z.string(),
  notes: z.string(),
  source: z.enum(['feed', 'custom']),
  status: z.enum(['in_force', 'scheduled', 'ended']),
});

export const scheduleResource = z.object({
  object: z.literal('schedule'),
  version: z.number().int(),
  status: z.enum(['draft', 'published', 'superseded']),
  effective_date: isoDate,
  pass_through_bp: z.number().int(),
  note: z.string(),
  line_count: z.number().int(),
  created_at: z.string(),
  published_at: z.string().nullable(),
  notice_url: z.string().nullable().describe('Public customer notice, for published and superseded schedules.'),
});

export const scheduleLineResource = z.object({
  object: z.literal('schedule_line'),
  schedule_version: z.number().int(),
  sku: z.string(),
  description: z.string(),
  hts: z.string(),
  origin: z.string(),
  unit_value_cents: z.number().int(),
  unit_price_cents: z.number().int(),
  duty_cents: z.number().int(),
  surcharge_cents: cents('The surcharge to charge per unit.'),
  basis: z.array(basisItem.extend({ source_url: z.string() })),
});

export const driftItemResource = z.object({
  object: z.literal('drift_item'),
  sku: z.string(),
  description: z.string(),
  status: z.enum(['over', 'under', 'unpublished']),
  live_surcharge_cents: z.number().int().nullable(),
  justified_surcharge_cents: z.number().int(),
  delta_cents: z.number().int(),
  annual_impact_cents: z.number().int(),
});

export const summaryResource = z.object({
  object: z.literal('summary'),
  as_of: isoDate,
  sku_count: z.number().int(),
  annual_exposure_cents: cents('Additional duty per year at today’s rates.'),
  annual_recovery_cents: cents('Recovered per year by the live schedule.'),
  recovery_rate_bp: z.number().int(),
  over: z.object({ count: z.number().int(), annual_cents: z.number().int() }),
  under: z.object({ count: z.number().int(), annual_cents: z.number().int() }),
  live_schedule_version: z.number().int().nullable(),
  pending_feed_updates: z.number().int(),
  upcoming: z.array(z.object({ date: isoDate, kind: z.enum(['starts', 'expires']), measure_code: z.string(), rate_bp: z.number().int() })),
});

export const feedUpdateResource = z.object({
  object: z.literal('feed_update'),
  code: z.string(),
  kind: z.enum(['new', 'changed', 'withdrawn']),
  revision: z.number().int(),
  changes: z.array(z.object({ field: z.string(), before: z.union([z.string(), z.number(), z.null()]), after: z.union([z.string(), z.number(), z.null()]) })),
  impact: z.object({ as_of: isoDate, skus: z.number().int(), annual_cents: z.number().int() }).nullable(),
});

export const importResultResource = z.object({
  object: z.literal('import_result'),
  dry_run: z.boolean(),
  rows: z.number().int(),
  created: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  impact: z.object({
    surcharge_changes: z.number().int().describe('SKUs whose justified surcharge changes, including new SKUs that carry one.'),
    annual_justified_delta_cents: cents('Change in justified surcharge per year at the uploaded volumes.'),
  }),
  changes: z
    .array(
      z.object({
        sku: z.string(),
        action: z.enum(['create', 'update']),
        changed_fields: z.array(z.string()),
        justified_surcharge_before_cents: z.number().int().nullable(),
        justified_surcharge_after_cents: z.number().int(),
      }),
    )
    .describe('Created and updated SKUs, up to 1,000. Unchanged rows are counted but not listed.'),
  changes_truncated: z.boolean(),
});

export const deletedSkuResource = z.object({ object: z.literal('sku'), sku: z.string(), deleted: z.literal(true) });

export const listOf = (item: z.ZodType) =>
  z.object({
    object: z.literal('list'),
    url: z.string(),
    data: z.array(item),
    has_more: z.boolean(),
    next_cursor: z.string().nullable().describe('Pass as "cursor" to get the next page. null on the last page.'),
  });

export const errorResource = z.object({
  error: z.object({
    type: z.string(),
    code: z.string(),
    message: z.string().describe('What went wrong with this request.'),
    fix: z.string().describe('What to change to make it work.'),
    param: z.string().optional(),
    errors: z.array(z.object({ param: z.string(), message: z.string() })).optional(),
    doc_url: z.string(),
    request_id: z.string(),
  }),
});

