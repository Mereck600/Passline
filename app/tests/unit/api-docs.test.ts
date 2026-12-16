import { describe, it, expect } from 'vitest';
import * as S from '../../src/api/schemas.js';
import * as E from '../../src/api/examples.js';
import { ERROR_CODES } from '../../src/api/errors.js';
import { ROUTES } from '../../src/api/routes.js';
import { API_DOCS } from '../../src/web/views/docs-api.js';

describe('API docs', () => {
  it('examples match the response schemas exactly', () => {
    expect(S.skuResource.parse(E.EXAMPLE_SKU)).toEqual(E.EXAMPLE_SKU);
    S.listOf(S.skuResource).parse(E.EXAMPLE_LIST);
    S.importResultResource.parse(E.EXAMPLE_IMPORT_RESULT);
    S.skuUploadBody.parse(E.EXAMPLE_UPLOAD);
    S.errorResource.parse(E.EXAMPLE_ERROR);
    expect(E.EXAMPLE_ERROR.error.code in ERROR_CODES).toBe(true);
  });

  it('documents every error code and every endpoint', () => {
    const [guide, reference] = API_DOCS;
    const guideHtml = guide!.sections.map((s) => String(s.body)).join('');
    for (const code of Object.keys(ERROR_CODES)) expect(guideHtml).toContain(`id="error-${code.replace(/_/g, '-')}"`);
    const refHtml = reference!.sections.map((s) => String(s.body)).join('');
    for (const r of ROUTES) expect(refHtml).toContain(`data-path="/api/v1${r.path}"`);
  });

  it('every error code has a fix and a valid status', () => {
    for (const [k, v] of Object.entries(ERROR_CODES)) {
      expect(v.fix.length, k).toBeGreaterThan(10);
      expect(v.status, k).toBeGreaterThanOrEqual(400);
    }
  });
});
