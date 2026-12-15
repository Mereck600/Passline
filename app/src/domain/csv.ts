/** Minimal RFC 4180 CSV parser plus catalog-import mapping. */
import { parseCents } from './money.js';
import { normHts } from './engine.js';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const s = text.replace(/^﻿/, '');
  while (i < s.length) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
      i++;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      i += ch === '\r' && s[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch;
    i++;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

/** Quote a value for CSV output; neutralises spreadsheet formula injection. */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: (string | number | null)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export interface CatalogRow {
  sku: string;
  description: string;
  hts: string;
  origin: string;
  unit_value_cents: number;
  unit_price_cents: number;
  annual_units: number;
}

export interface ImportResult {
  rows: CatalogRow[];
  errors: { line: number; message: string }[];
}

const ALIASES: Record<keyof CatalogRow, string[]> = {
  sku: ['sku', 'item', 'item number', 'item_no', 'part number', 'part'],
  description: ['description', 'desc', 'name', 'item description', 'product'],
  hts: ['hts', 'hts code', 'hts_code', 'htsus', 'hs code', 'tariff code'],
  origin: ['origin', 'country of origin', 'coo', 'country'],
  unit_value_cents: ['unit value', 'customs value', 'unit_value', 'unit cost', 'cost', 'entered value'],
  unit_price_cents: ['unit price', 'price', 'sell price', 'unit_price', 'list price'],
  annual_units: ['annual units', 'annual_units', 'units per year', 'annual volume', 'volume', 'qty'],
};

export const MAX_IMPORT_ROWS = 25000;

export function mapCatalog(text: string): ImportResult {
  const table = parseCsv(text);
  const errors: ImportResult['errors'] = [];
  if (table.length < 2) return { rows: [], errors: [{ line: 1, message: 'Add a header row and at least one SKU row.' }] };
  if (table.length - 1 > MAX_IMPORT_ROWS)
    return { rows: [], errors: [{ line: 1, message: `Split the file: imports are limited to ${MAX_IMPORT_ROWS.toLocaleString('en-US')} rows.` }] };

  const header = table[0]!.map((h) => h.trim().toLowerCase());
  const idx = {} as Record<keyof CatalogRow, number>;
  for (const key of Object.keys(ALIASES) as (keyof CatalogRow)[]) {
    idx[key] = header.findIndex((h) => ALIASES[key].includes(h));
  }
  const required: (keyof CatalogRow)[] = ['sku', 'hts', 'origin', 'unit_value_cents', 'unit_price_cents'];
  const missing = required.filter((k) => idx[k] < 0);
  if (missing.length) {
    const names = missing.map((k) => ALIASES[k][0]).join(', ');
    return { rows: [], errors: [{ line: 1, message: `Missing column(s): ${names}. Rename your headers or use the template.` }] };
  }

  const rows: CatalogRow[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((r, n) => {
    const line = n + 2;
    const get = (k: keyof CatalogRow) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim() : '');
    const sku = get('sku');
    const hts = normHts(get('hts'));
    const origin = get('origin').toUpperCase();
    const value = parseCents(get('unit_value_cents'));
    const price = parseCents(get('unit_price_cents'));
    const unitsRaw = get('annual_units').replace(/,/g, '');
    const units = unitsRaw === '' ? 0 : Number(unitsRaw);
    const problems: string[] = [];
    if (!sku) problems.push('SKU is empty');
    else if (sku.length > 64) problems.push('SKU is longer than 64 characters');
    else if (seen.has(sku.toLowerCase())) problems.push(`SKU ${sku} appears twice`);
    if (hts.length < 6 || hts.length > 10) problems.push('HTS must have 6–10 digits');
    if (!/^[A-Z]{2}$/.test(origin)) problems.push('Origin must be a 2-letter country code (e.g. CN)');
    if (value === null || value < 0) problems.push('Unit value must be a non-negative amount');
    if (price === null || price < 0) problems.push('Unit price must be a non-negative amount');
    if (!Number.isInteger(units) || units < 0) problems.push('Annual units must be a whole number');
    if (problems.length) {
      errors.push({ line, message: problems.join('; ') });
      return;
    }
    seen.add(sku.toLowerCase());
    rows.push({
      sku,
      description: get('description').slice(0, 200),
      hts,
      origin,
      unit_value_cents: value!,
      unit_price_cents: price!,
      annual_units: units,
    });
  });
  return { rows, errors };
}

