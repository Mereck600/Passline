import { describe, it, expect } from 'vitest';
import {
  applicableMeasures, computeLine, drift, dutyFor, htsMatches, isActiveOn, originMatches, surchargeFor, upcomingChanges, normHts,
  type Measure,
} from '../../src/domain/engine.js';

let nextId = 1;
const m = (over: Partial<Measure>): Measure => ({
  id: nextId++,
  code: 'M' + nextId,
  name: 'Measure',
  authority: 'Section 301',
  rate_bp: 2500,
  hts_prefixes: '',
  origins: '*',
  excluded_by: '',
  effective_from: '2025-01-01',
  effective_to: null,
  refundable: 0,
  source_url: 'https://example.gov',
  ...over,
});

const policy = { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 50 };

describe('matching', () => {
  it('normalises HTS codes by stripping punctuation', () => {
    expect(normHts('7318.15.2065')).toBe('7318152065');
    expect(normHts(' 8471 30 ')).toBe('847130');
  });

  it('matches HTS prefixes regardless of dots, and empty prefix list matches everything', () => {
    expect(htsMatches({ hts_prefixes: '7318.15' }, '7318152065')).toBe(true);
    expect(htsMatches({ hts_prefixes: '8471, 7318' }, '7318.15.2065')).toBe(true);
    expect(htsMatches({ hts_prefixes: '8471' }, '7318152065')).toBe(false);
    expect(htsMatches({ hts_prefixes: '' }, '0101210010')).toBe(true);
  });

  it('matches origins case-insensitively and supports *', () => {
    expect(originMatches({ origins: 'CN,VN' }, 'vn')).toBe(true);
    expect(originMatches({ origins: 'CN' }, 'MX')).toBe(false);
    expect(originMatches({ origins: '*' }, 'MX')).toBe(true);
  });

  it('treats effective windows as inclusive on both ends', () => {
    const w = { effective_from: '2026-02-24', effective_to: '2026-07-24' };
    expect(isActiveOn(w, '2026-02-23')).toBe(false);
    expect(isActiveOn(w, '2026-02-24')).toBe(true);
    expect(isActiveOn(w, '2026-07-24')).toBe(true);
    expect(isActiveOn(w, '2026-07-25')).toBe(false);
    expect(isActiveOn({ effective_from: '2020-01-01', effective_to: null }, '2099-01-01')).toBe(true);
  });
});

describe('stacking', () => {
  const s232 = m({ code: 'S232', authority: 'Section 232', rate_bp: 5000, hts_prefixes: '7318' });
  const s122 = m({ code: 'S122', authority: 'Section 122', rate_bp: 1000, excluded_by: 'Section 232' });
  const s301 = m({ code: 'S301', authority: 'Section 301', rate_bp: 2500, origins: 'CN', hts_prefixes: '7318' });

  it('drops a measure when an excluding authority also applies', () => {
    const r = applicableMeasures({ hts: '7318152065', origin: 'CN', unit_value_cents: 1000 }, [s232, s122, s301], '2026-03-01');
    expect(r.applied.map((x) => x.code)).toEqual(['S232', 'S301']);
    expect(r.excluded).toEqual([{ code: 'S122', reason: 'Not stacked with Section 232' }]);
  });

  it('keeps the measure when the excluding authority does not apply', () => {
    const r = applicableMeasures({ hts: '8536200040', origin: 'CN', unit_value_cents: 1000 }, [s232, s122, s301], '2026-03-01');
    expect(r.applied.map((x) => x.code)).toEqual(['S122']);
  });

  it('never excludes a measure by its own authority', () => {
    const a = m({ code: 'A', authority: 'Section 301', excluded_by: 'Section 301' });
    const r = applicableMeasures({ hts: '1234567890', origin: 'CN', unit_value_cents: 1000 }, [a], '2026-03-01');
    expect(r.applied).toHaveLength(1);
  });

  it('orders applied measures by rate, highest first', () => {
    const lo = m({ code: 'LO', rate_bp: 750 });
    const hi = m({ code: 'HI', rate_bp: 2500, authority: 'Section 232' });
    const r = applicableMeasures({ hts: '1234567890', origin: 'CN', unit_value_cents: 1000 }, [lo, hi], '2026-03-01');
    expect(r.applied.map((x) => x.code)).toEqual(['HI', 'LO']);
  });
});

describe('duty and surcharge math', () => {
  it('computes ad valorem duty in integer cents with half-up rounding', () => {
    expect(dutyFor(640, 2500)).toBe(160);
    expect(dutyFor(333, 750)).toBe(25); // 24.975 → 25
    expect(dutyFor(0, 2500)).toBe(0);
  });

  it('rounds each measure separately and sums', () => {
    const a = m({ code: 'A', rate_bp: 750 });
    const b = m({ code: 'B', rate_bp: 750, authority: 'Section 232' });
    const r = computeLine({ hts: '1234567890', origin: 'CN', unit_value_cents: 333 }, [a, b], '2026-03-01', policy);
    expect(r.basis.map((x) => x.duty_cents)).toEqual([25, 25]);
    expect(r.duty_cents).toBe(50);
  });

  it('applies pass-through and rounds the surcharge up to the increment', () => {
    expect(surchargeFor(160, { pass_through_bp: 10000, rounding_cents: 1 })).toBe(160);
    expect(surchargeFor(160, { pass_through_bp: 5000, rounding_cents: 1 })).toBe(80);
    expect(surchargeFor(161, { pass_through_bp: 5000, rounding_cents: 1 })).toBe(81); // 80.5 → 81
    expect(surchargeFor(161, { pass_through_bp: 10000, rounding_cents: 25 })).toBe(175);
    expect(surchargeFor(0, { pass_through_bp: 10000, rounding_cents: 25 })).toBe(0);
  });

  it('does not over-round exact float products', () => {
    // 0.07 * 10000 style float noise must not push a whole cent up.
    expect(surchargeFor(700, { pass_through_bp: 10000, rounding_cents: 1 })).toBe(700);
    expect(surchargeFor(29, { pass_through_bp: 7000, rounding_cents: 1 })).toBe(21); // 20.3 → 21
  });

  it('records the basis with citation and window for each applied measure', () => {
    const a = m({ code: 'A', name: 'List 3', rate_bp: 2500, effective_to: '2027-01-01' });
    const r = computeLine({ hts: '1234567890', origin: 'CN', unit_value_cents: 1000 }, [a], '2026-03-01', policy);
    expect(r.basis[0]).toMatchObject({ code: 'A', name: 'List 3', rate_bp: 2500, duty_cents: 250, source_url: 'https://example.gov', effective_to: '2027-01-01' });
  });

  it('returns zero for products no measure touches', () => {
    const a = m({ code: 'A', origins: 'CN' });
    const r = computeLine({ hts: '1234567890', origin: 'US', unit_value_cents: 1000 }, [a], '2026-03-01', policy);
    expect(r).toMatchObject({ duty_cents: 0, surcharge_cents: 0, basis: [] });
  });
});

describe('drift', () => {
  it('flags over-collection when live exceeds justified beyond the threshold', () => {
    const d = drift(300, 100, 2000, 10, 50); // delta 200 = 10% of price
    expect(d).toMatchObject({ status: 'over', delta_cents: 200, annual_impact_cents: 2000 });
  });

  it('flags under-recovery when live is below justified', () => {
    const d = drift(100, 300, 2000, 10, 50);
    expect(d).toMatchObject({ status: 'under', delta_cents: -200, annual_impact_cents: -2000 });
  });

  it('treats differences below the threshold as in line', () => {
    expect(drift(100, 105, 10000, 10, 50).status).toBe('ok'); // 0.05% of price
    expect(drift(100, 100, 10000, 10, 50).status).toBe('ok');
  });

  it('marks SKUs as unpublished when no schedule is live and a surcharge is justified', () => {
    expect(drift(null, 250, 1000, 4, 50)).toMatchObject({ status: 'unpublished', delta_cents: -250, annual_impact_cents: -1000 });
    expect(drift(null, 0, 1000, 4, 50).status).toBe('ok');
  });

  it('guards against a zero sell price', () => {
    expect(drift(10, 0, 0, 1, 50).status).toBe('over');
  });
});

describe('upcoming changes', () => {
  it('lists starts and expiries inside the horizon, sorted by date', () => {
    const a = m({ code: 'A', effective_from: '2027-01-10' });
    const b = m({ code: 'B', effective_from: '2025-01-01', effective_to: '2026-12-31' });
    const c = m({ code: 'C', effective_from: '2028-01-01' });
    const u = upcomingChanges([a, b, c], '2026-12-15', 60);
    expect(u.map((x) => [x.measure.code, x.kind, x.date])).toEqual([
      ['B', 'expires', '2026-12-31'],
      ['A', 'starts', '2027-01-10'],
    ]);
  });
});
