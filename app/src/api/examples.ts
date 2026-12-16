/** Example payloads for the API docs. tests/unit/api-docs.test.ts validates each against its schema. */

export const EXAMPLE_SKU = {
  object: 'sku',
  sku: 'FB-HX-0516',
  description: 'Hex bolt, grade 8, 5/16" × 1", box of 100',
  hts: '7318152065',
  origin: 'CN',
  unit_value_cents: 640,
  unit_price_cents: 1890,
  annual_units: 4200,
  updated_at: '2026-12-16T14:52:19Z',
  evaluation: {
    as_of: '2026-12-16',
    duty_cents: 480,
    justified_surcharge_cents: 480,
    live_surcharge_cents: 580,
    drift_status: 'over',
    drift_delta_cents: 100,
    annual_impact_cents: 420000,
    measures: [
      { code: 'S232-STEEL', name: 'Section 232 steel derivatives', authority: 'Section 232', rate_bp: 5000, duty_cents: 320 },
      { code: 'S301-CN-L1-3', name: 'Section 301 China, Lists 1–3', authority: 'Section 301', rate_bp: 2500, duty_cents: 160 },
    ],
    excluded: [{ code: 'S301-FL', reason: 'Not stacked with Section 232' }],
  },
};

export const EXAMPLE_LIST = {
  object: 'list',
  url: '/api/v1/skus',
  data: [EXAMPLE_SKU],
  has_more: true,
  next_cursor: 'eyJsIjoic2t1cyIsImsiOlsiRkItSFgtMDUxNiIsMV19',
};

export const EXAMPLE_UPLOAD = {
  dry_run: true,
  skus: [
    { sku: 'FB-HX-0516', description: 'Hex bolt, grade 8, 5/16" × 1", box of 100', hts: '7318.15.2065', origin: 'CN', unit_value_cents: 640, unit_price_cents: 1990, annual_units: 4200 },
    { sku: 'FB-HX-0625', description: 'Hex bolt, grade 8, 5/8" × 2", box of 25', hts: '7318.15.2065', origin: 'CN', unit_value_cents: 900, unit_price_cents: 2450, annual_units: 1200 },
  ],
};

export const EXAMPLE_IMPORT_RESULT = {
  object: 'import_result',
  dry_run: true,
  rows: 2,
  created: 1,
  updated: 1,
  unchanged: 0,
  impact: { surcharge_changes: 1, annual_justified_delta_cents: 810000 },
  changes: [
    { sku: 'FB-HX-0516', action: 'update', changed_fields: ['unit_price_cents'], justified_surcharge_before_cents: 480, justified_surcharge_after_cents: 480 },
    { sku: 'FB-HX-0625', action: 'create', changed_fields: [], justified_surcharge_before_cents: null, justified_surcharge_after_cents: 675 },
  ],
  changes_truncated: false,
};

export const EXAMPLE_ERROR = {
  error: {
    type: 'invalid_request_error',
    code: 'import_invalid',
    message: '1 uploaded row is invalid. Nothing was saved. skus[1].hts: must have 6 to 10 digits, like "7318.15.2065".',
    fix: 'Correct every row listed in "errors" and send the whole upload again.',
    param: 'skus[1].hts',
    errors: [{ param: 'skus[1].hts', message: 'must have 6 to 10 digits, like "7318.15.2065"' }],
    doc_url: 'https://app.passline.example/docs/api#error-import-invalid',
    request_id: 'req_4fQ2mXc9TzKp',
  },
};
