import { describe, it, expect } from 'vitest';
import { buildWorksheet, liveWindows, type HistLine } from '../../src/services/refunds.js';
import { safeNext } from '../../src/web/routes/public.js';
import type { Measure } from '../../src/domain/engine.js';

const ieepa: Measure = {
  id: 1, code: 'IEEPA', name: 'IEEPA', authority: 'IEEPA', rate_bp: 1000, hts_prefixes: '', origins: '*', excluded_by: '',
  effective_from: '2025-04-05', effective_to: '2026-02-20', refundable: 1, source_url: '',
};
const basis = (code: string, duty: number) => ({ code, name: code, authority: code, rate_bp: 0, duty_cents: duty, source_url: '', effective_from: '2025-01-01', effective_to: null });

describe('live windows', () => {
  it('runs each version until the day before the next one and the last until today', () => {
    const w = liveWindows([{ id: 2, version: 2, effective_date: '2026-03-01' }, { id: 1, version: 1, effective_date: '2026-01-01' }], '2026-12-15');
    expect(w.map((x) => [x.s.version, x.from, x.to])).toEqual([[1, '2026-01-01', '2026-02-28'], [2, '2026-03-01', '2026-12-15']]);
  });
});

describe('refund worksheet', () => {
  it('attributes the surcharge pro-rata to the refundable measure over the overlapping days', () => {
    // v1 live 2026-01-01 .. 2026-02-28; IEEPA ends 2026-02-20 → 51 days overlap.
    const schedules = [{ id: 1, version: 1, effective_date: '2026-01-01' }, { id: 2, version: 2, effective_date: '2026-03-01' }];
    const l1: HistLine[] = [{ sku: 'A', description: 'a', duty_cents: 300, surcharge_cents: 300, basis: [basis('IEEPA', 100), basis('S301', 200)] }];
    const l2: HistLine[] = [{ sku: 'A', description: 'a', duty_cents: 200, surcharge_cents: 200, basis: [basis('S301', 200)] }];
    const ws = buildWorksheet(ieepa, schedules, new Map([[1, l1], [2, l2]]), [{ sku: 'a', annual_units: 365 }], '2026-12-15');
    expect(ws.periods).toEqual([{ version: 1, from: '2026-01-01', to: '2026-02-20', days: 51, collected_cents: 5100 }]);
    expect(ws.collected_cents).toBe(5100); // $1 attributable × 51 units
    expect(ws.skus).toEqual([{ sku: 'A', description: 'a', units: 51, collected_cents: 5100 }]);
  });

  it('respects partial pass-through', () => {
    const l: HistLine[] = [{ sku: 'A', description: 'a', duty_cents: 200, surcharge_cents: 100, basis: [basis('IEEPA', 200)] }];
    const ws = buildWorksheet(ieepa, [{ id: 1, version: 1, effective_date: '2026-02-11' }], new Map([[1, l]]), [{ sku: 'A', annual_units: 365 }], '2026-12-15');
    expect(ws.collected_cents).toBe(1000); // 10 days × $1
  });

  it('returns no periods when no schedule overlaps the measure', () => {
    const ws = buildWorksheet(ieepa, [{ id: 1, version: 1, effective_date: '2026-06-01' }], new Map(), [], '2026-12-15');
    expect(ws.periods).toEqual([]);
    expect(ws.collected_cents).toBe(0);
  });
});

describe('post-login redirect guard', () => {
  it('only allows in-app paths', () => {
    expect(safeNext('/app/catalog?status=over')).toBe('/app/catalog?status=over');
    expect(safeNext('/app')).toBe('/app');
    expect(safeNext('https://evil.example')).toBe('');
    expect(safeNext('//evil.example/app')).toBe('');
    expect(safeNext('/app//evil')).toBe('');
    expect(safeNext('/apple')).toBe('');
    expect(safeNext(undefined)).toBe('');
  });
});
