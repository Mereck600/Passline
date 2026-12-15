import { describe, it, expect } from 'vitest';
import { parseCsv, mapCatalog, csvCell, toCsv, MAX_IMPORT_ROWS } from '../../src/domain/csv.js';
import { parseCents, parseBp, ceilTo, isIsoDate, addDays, fmtCents, fmtBp } from '../../src/domain/money.js';
import { html, raw, escape } from '../../src/web/html.js';
import { hashPassword, verifyPassword, RateLimiter } from '../../src/auth/auth.js';

describe('CSV parser', () => {
  it('handles quotes, escaped quotes, commas and CRLF', () => {
    const rows = parseCsv('a,b,c\r\n"x, y","he said ""hi""",3\r\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', '3'],
    ]);
  });

  it('handles newlines inside quoted fields, a BOM, and skips blank lines', () => {
    expect(parseCsv('﻿a,b\n"line1\nline2",2\n\n')).toEqual([
      ['a', 'b'],
      ['line1\nline2', '2'],
    ]);
  });

  it('parses a final row without a trailing newline', () => {
    expect(parseCsv('a\n1')).toEqual([['a'], ['1']]);
  });
});

describe('catalog import mapping', () => {
  const header = 'SKU,Description,HTS Code,Country of Origin,Unit Cost,Price,Annual Units\n';

  it('maps aliased headers and converts money to cents', () => {
    const r = mapCatalog(header + 'A-1,Bolt,7318.15.2065,cn,$6.40,"1,018.90","4,200"\n');
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { sku: 'A-1', description: 'Bolt', hts: '7318152065', origin: 'CN', unit_value_cents: 640, unit_price_cents: 101890, annual_units: 4200 },
    ]);
  });

  it('defaults missing annual units to zero', () => {
    const r = mapCatalog('sku,hts,origin,unit value,unit price\nA,731815,CN,1,2\n');
    expect(r.rows[0]!.annual_units).toBe(0);
  });

  it('reports every bad row with its line number and imports nothing for those rows', () => {
    const r = mapCatalog(header + 'A,,7318152065,CN,1,2,3\n,Bolt,12,CHN,x,-1,1.5\nA,Dup,7318152065,CN,1,2,3\n');
    expect(r.rows.map((x) => x.sku)).toEqual(['A']);
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0]!.line).toBe(3);
    expect(r.errors[0]!.message).toContain('SKU is empty');
    expect(r.errors[0]!.message).toContain('HTS must have 6–10 digits');
    expect(r.errors[0]!.message).toContain('Origin must be a 2-letter');
    expect(r.errors[1]).toEqual({ line: 4, message: 'SKU A appears twice' });
  });

  it('names missing required columns', () => {
    const r = mapCatalog('sku,description\nA,B\n');
    expect(r.errors[0]!.message).toMatch(/Missing column\(s\): hts, origin, unit value, unit price/);
  });

  it('rejects an empty file and oversized files', () => {
    expect(mapCatalog('').errors[0]!.message).toMatch(/header row/);
    const big = 'sku,hts,origin,unit value,unit price\n' + 'A,731815,CN,1,2\n'.repeat(MAX_IMPORT_ROWS + 1);
    expect(mapCatalog(big).errors[0]!.message).toMatch(/limited to/);
  });
});

describe('CSV output', () => {
  it('quotes when needed and neutralises formula injection', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "x"')).toBe('"say ""x"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', 2]])).toBe('a,1\r\nb,2\r\n');
  });
});

describe('money and dates', () => {
  it('parses money strings to integer cents', () => {
    expect(parseCents('$1,234.56')).toBe(123456);
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('0.1')).toBe(10);
    expect(parseCents('1.005')).toBe(101);
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('')).toBeNull();
  });

  it('parses percentages to basis points', () => {
    expect(parseBp('25')).toBe(2500);
    expect(parseBp('7.5%')).toBe(750);
    expect(parseBp('0.25')).toBe(25);
    expect(parseBp('-1')).toBeNull();
    expect(parseBp('1.234')).toBeNull();
  });

  it('rounds up to an increment', () => {
    expect(ceilTo(161, 25)).toBe(175);
    expect(ceilTo(175, 25)).toBe(175);
    expect(ceilTo(161, 1)).toBe(161);
  });

  it('validates ISO dates strictly and adds days across month ends', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
    expect(addDays('2026-12-15', 60)).toBe('2027-02-13');
  });

  it('formats with Intl', () => {
    expect(fmtCents(123456)).toBe('$1,234.56');
    expect(fmtBp(750)).toBe('7.5%');
  });
});

describe('HTML templating', () => {
  it('escapes interpolated values', () => {
    const evil = '<script>alert("x")</script>';
    expect(html`<p>${evil}</p>`.value).toBe('<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
    expect(html`<a title="${"' onmouseover='x"}">`.value).toBe('<a title="&#39; onmouseover=&#39;x">');
  });

  it('passes through nested templates and raw values, and drops null/false', () => {
    const inner = html`<b>${'&'}</b>`;
    expect(html`<p>${inner}${raw('<i>ok</i>')}${null}${false}${[html`<u>1</u>`, '2']}</p>`.value).toBe('<p><b>&amp;</b><i>ok</i><u>1</u>2</p>');
    expect(escape(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe('auth primitives', () => {
  it('hashes and verifies passwords; rejects wrong ones and malformed hashes', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('rate limiter allows max hits per window then blocks until reset', () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.take('k', 0)).toBe(true);
    expect(rl.take('k', 1)).toBe(true);
    expect(rl.take('k', 2)).toBe(false);
    expect(rl.take('k', 1001)).toBe(true);
    rl.reset('k');
    expect(rl.take('k', 1002)).toBe(true);
  });
});
