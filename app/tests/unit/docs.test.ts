import { describe, it, expect } from 'vitest';
import { DOCS, docBySlug, sectionText } from '../../src/web/views/docs-content.js';
import { searchDocs } from '../../src/web/views/docs.js';
import { computeLine, drift, type Measure } from '../../src/domain/engine.js';
import { mapCatalog } from '../../src/domain/csv.js';
import { MEASURE_LIBRARY } from '../../src/db/seed.js';
import { buildWorksheet } from '../../src/services/refunds.js';

const library: Measure[] = MEASURE_LIBRARY.map((m, i) => ({ ...m, id: i + 1 }));
const text = (slug: string, id: string) => sectionText(docBySlug.get(slug)!.sections.find((s) => s.id === id)!);

describe('documentation structure', () => {
  it('has unique slugs and unique section ids per article', () => {
    expect(new Set(DOCS.map((d) => d.slug)).size).toBe(DOCS.length);
    for (const d of DOCS) expect(new Set(d.sections.map((s) => s.id)).size, d.slug).toBe(d.sections.length);
  });

  it('every internal /docs link points at an existing article and anchor', () => {
    const anchors = (slug: string) => {
      const d = docBySlug.get(slug)!;
      const ids = new Set(d.sections.map((s) => s.id));
      for (const s of d.sections) for (const m of s.body.value.matchAll(/\sid="([^"]+)"/g)) ids.add(m[1]!);
      return ids;
    };
    for (const d of DOCS) {
      for (const s of d.sections) {
        for (const [, slug, hash] of s.body.value.matchAll(/href="\/docs\/([a-z-]+)(?:#([a-z0-9-]+))?"/g)) {
          expect(docBySlug.has(slug!), `${d.slug}#${s.id} → ${slug}`).toBe(true);
          if (hash) expect(anchors(slug!).has(hash), `${d.slug}#${s.id} → ${slug}#${hash}`).toBe(true);
        }
        for (const [, hash] of s.body.value.matchAll(/href="#([a-z0-9-]+)"/g))
          expect(anchors(d.slug).has(hash!), `${d.slug}#${s.id} → #${hash}`).toBe(true);
      }
    }
  });
});

describe('worked examples match the engine', () => {
  const bolt = { hts: '7318152065', origin: 'CN', unit_value_cents: 640 };

  it('stacked duty example: $4.80 duty, forced-labor duty excluded by Section 232', () => {
    const r = computeLine(bolt, library, '2026-12-15', { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 50 });
    expect(r.duty_cents).toBe(480);
    expect(r.surcharge_cents).toBe(480);
    expect(r.basis.map((b) => [b.code, b.duty_cents])).toEqual([
      ['S232-STEEL', 320],
      ['S301-CN-L1-3', 160],
    ]);
    expect(r.excluded.map((e) => e.code)).toEqual(['S301-FL']);
    const t = text('calculations', 'example-stack');
    expect(t).toContain('$3.20');
    expect(t).toContain('$1.60');
    expect(t).toContain('$4.80');
  });

  it('80% pass-through with 25¢ rounding gives $4.00', () => {
    const r = computeLine(bolt, library, '2026-12-15', { pass_through_bp: 8000, rounding_cents: 25, drift_threshold_bp: 50 });
    expect(r.surcharge_cents).toBe(400);
    expect(text('calculations', 'example-stack')).toContain('$4.00');
  });

  it('Section 122 expiry example (wooden chair from Mexico): $1.00 live, $0.00 justified, $2,000 a year over-collected', () => {
    const chair = { hts: '940360', origin: 'MX', unit_value_cents: 1000 };
    const policy = { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 50 };
    const june = computeLine(chair, library, '2026-06-15', policy);
    expect(june.surcharge_cents).toBe(100);
    expect(june.basis.map((b) => b.code)).toEqual(['S122-GLOBAL']);
    expect(computeLine(chair, library, '2026-07-25', policy).surcharge_cents).toBe(0);
    expect(text('drift', 'example')).toContain('$2,000');
    const d = drift(100, 0, 2500, 2000, 50);
    expect(d.status).toBe('over');
    expect(d.annual_impact_cents).toBe(200000);
  });

  it('threshold example: on a $25.00 price, 10¢ is in line and 13¢ is drift', () => {
    expect(drift(110, 100, 2500, 1, 50).status).toBe('ok');
    expect(drift(113, 100, 2500, 1, 50).status).toBe('over');
  });

  it('refund attribution example: $1.00 of a $4.00 surcharge is attributed to a $1.00-of-$4.00 duty', () => {
    const m = { ...library.find((x) => x.code === 'IEEPA-CN')!, effective_from: '2025-01-01', effective_to: '2025-12-31' };
    const ws = buildWorksheet(
      m,
      [{ id: 1, version: 1, effective_date: '2025-01-01' }],
      new Map([[1, [{ sku: 'A', description: '', duty_cents: 400, surcharge_cents: 400, basis: [{ code: 'IEEPA-CN', duty_cents: 100 } as never] }]]]),
      [{ sku: 'A', annual_units: 365 }],
      '2025-12-31',
    );
    expect(ws.collected_cents).toBe(100 * 365);
  });

  it('rate feed impact example: List 4A 7.5% → 15% on the CN boot moves +$1,620 a year', () => {
    const boot = { hts: '6402914050', origin: 'CN', unit_value_cents: 2400 };
    const policy = { pass_through_bp: 10000, rounding_cents: 1, drift_threshold_bp: 50 };
    const before = computeLine(boot, library, '2026-12-15', policy);
    const raised = library.map((m) => (m.code === 'S301-CN-L4A' ? { ...m, rate_bp: 1500 } : m));
    const after = computeLine(boot, raised, '2026-12-15', policy);
    expect(before.basis.find((b) => b.code === 'S301-CN-L4A')!.duty_cents).toBe(180);
    expect(after.basis.find((b) => b.code === 'S301-CN-L4A')!.duty_cents).toBe(360);
    expect((after.surcharge_cents - before.surcharge_cents) * 900).toBe(162000);
    expect(text('rate-feed', 'impact')).toContain('+$1,620 a year');
  });

  it('the example CSV in the import guide imports cleanly', () => {
    const body = docBySlug.get('importing')!.sections.find((s) => s.id === 'columns')!.body.value;
    const csv = /<pre class="code"><code>([\s\S]*?)<\/code><\/pre>/.exec(body)![1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const r = mapCatalog(csv);
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ sku: 'ABC-100', hts: '7318152065', unit_value_cents: 640, unit_price_cents: 1890, annual_units: 4200 });
  });

  it('every header name listed in the import guide is recognised', () => {
    const body = docBySlug.get('importing')!.sections.find((s) => s.id === 'columns')!.body.value;
    const cells = [...body.matchAll(/<td class="mono">([^<]+)<\/td>/g)].map((m) => m[1]!.split(',').map((x) => x.trim()));
    expect(cells).toHaveLength(7);
    const base = ['sku', 'description', 'hts', 'origin', 'unit value', 'unit price', 'annual units'];
    const sample = ['X-1', 'Thing', '7318.15.2065', 'CN', '1.00', '2.00', '3'];
    cells.forEach((aliases, col) => {
      for (const alias of aliases) {
        const header = base.map((h, i) => (i === col ? alias : h));
        const r = mapCatalog(`${header.join(',')}\n${sample.join(',')}`);
        expect(r.errors, `${alias}`).toEqual([]);
        expect(r.rows).toHaveLength(1);
      }
    });
  });
});

describe('documentation search', () => {
  it('finds sections by words and ranks title matches first', () => {
    const hits = searchDocs('drift threshold');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.article.slug).toBe('drift');
    expect(hits[0]!.sectionId).toBe('threshold');
  });

  it('requires every word and ignores one-letter words', () => {
    expect(searchDocs('zzzunknownword')).toEqual([]);
    expect(searchDocs('a')).toEqual([]);
    expect(searchDocs('csv import').every((h) => /csv/i.test(sectionText(h.article.sections.find((s) => s.id === h.sectionId)!) + h.sectionTitle))).toBe(true);
  });

  it('escapes the query in snippets', () => {
    const hits = searchDocs('<script> import');
    for (const h of hits) expect(h.snippet.value).not.toContain('<script>');
  });
});
