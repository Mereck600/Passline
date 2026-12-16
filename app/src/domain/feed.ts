/**
 * Live rate feed: document validation, per-workspace update detection, and
 * Federal Register notice parsing. Pure functions: no I/O, no clock reads.
 */
import { z } from 'zod';
import { normHts } from './engine.js';
import { isIsoDate } from './money.js';

export const FEED_FORMAT = 'passline-rate-feed';
export const FEED_MAX_MEASURES = 5000;

/** Fields a feed controls on a measure. `code` is the key and never changes. */
export const FEED_FIELDS = [
  'name', 'authority', 'rate_bp', 'hts_prefixes', 'origins', 'excluded_by',
  'effective_from', 'effective_to', 'refundable', 'source_url', 'notes',
] as const;
export type FeedField = (typeof FEED_FIELDS)[number];

export interface MeasureFields {
  name: string;
  authority: string;
  rate_bp: number;
  hts_prefixes: string;
  origins: string;
  excluded_by: string;
  effective_from: string;
  effective_to: string | null;
  refundable: number;
  source_url: string;
  notes: string;
}

export interface FeedMeasureInput extends MeasureFields {
  code: string;
}

export interface FeedMeasure extends FeedMeasureInput {
  status: 'active' | 'withdrawn';
  revision: number;
  updated_at: string;
}

const csv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

const date = z.string().refine(isIsoDate, 'must be a date in YYYY-MM-DD form');

const measureSchema = z
  .object({
    code: z.string().regex(/^[A-Za-z0-9._-]{2,40}$/, 'must be 2–40 letters, digits, dots or dashes'),
    name: z.string().trim().min(1).max(120),
    authority: z.string().trim().min(1).max(60),
    rate_bp: z.number().int().min(0).max(100000),
    hts_prefixes: z.string().max(4000).default(''),
    origins: z.string().max(1000).default('*'),
    excluded_by: z.string().max(300).default(''),
    effective_from: date,
    effective_to: date.nullable().default(null),
    refundable: z.union([z.boolean(), z.literal(0), z.literal(1)]).default(false),
    source_url: z.string().max(500).regex(/^(https?:\/\/\S+)?$/i, 'must be an http(s) URL').default(''),
    notes: z.string().max(1000).default(''),
  })
  .superRefine((m, ctx) => {
    const prefixes = csv(m.hts_prefixes).map(normHts);
    if (prefixes.some((p) => p.length < 2 || p.length > 10))
      ctx.addIssue({ code: 'custom', path: ['hts_prefixes'], message: 'each prefix needs 2–10 digits' });
    const origins = csv(m.origins).map((o) => o.toUpperCase());
    if (!origins.length || origins.some((o) => o !== '*' && !/^[A-Z]{2}$/.test(o)))
      ctx.addIssue({ code: 'custom', path: ['origins'], message: 'use two-letter country codes or *' });
    if (m.effective_to && m.effective_to < m.effective_from)
      ctx.addIssue({ code: 'custom', path: ['effective_to'], message: 'must be on or after effective_from' });
  })
  .transform(
    (m): FeedMeasureInput => ({
      code: m.code,
      name: m.name,
      authority: m.authority,
      rate_bp: m.rate_bp,
      hts_prefixes: csv(m.hts_prefixes).map(normHts).join(','),
      origins: csv(m.origins).map((o) => o.toUpperCase()).join(','),
      excluded_by: csv(m.excluded_by).join(','),
      effective_from: m.effective_from,
      effective_to: m.effective_to,
      refundable: m.refundable === true || m.refundable === 1 ? 1 : 0,
      source_url: m.source_url,
      notes: m.notes,
    }),
  );

const docSchema = z.object({
  format: z.literal(FEED_FORMAT),
  version: z.literal(1),
  generated_at: z.string().max(40).optional(),
  measures: z.array(measureSchema).min(1, 'the feed lists no measures').max(FEED_MAX_MEASURES),
});

export interface FeedDocument {
  generated_at?: string;
  measures: FeedMeasureInput[];
}

export type ParseResult = { ok: true; doc: FeedDocument } | { ok: false; error: string };

/** Validate a feed document. Any invalid measure rejects the whole document. */
export function parseFeedDocument(input: unknown): ParseResult {
  const r = docSchema.safeParse(input);
  if (!r.success) {
    const issues = r.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'document'}: ${i.message}`);
    const more = r.error.issues.length > 5 ? ` (and ${r.error.issues.length - 5} more)` : '';
    return { ok: false, error: issues.join('; ') + more };
  }
  const seen = new Set<string>();
  for (const m of r.data.measures) {
    const k = m.code.toLowerCase();
    if (seen.has(k)) return { ok: false, error: `measures: code ${m.code} appears more than once` };
    seen.add(k);
  }
  return { ok: true, doc: { generated_at: r.data.generated_at, measures: r.data.measures } };
}

export const fieldsOf = (m: MeasureFields): MeasureFields => ({
  name: m.name,
  authority: m.authority,
  rate_bp: m.rate_bp,
  hts_prefixes: m.hts_prefixes,
  origins: m.origins,
  excluded_by: m.excluded_by,
  effective_from: m.effective_from,
  effective_to: m.effective_to ?? null,
  refundable: m.refundable ? 1 : 0,
  source_url: m.source_url,
  notes: m.notes,
});

export interface FieldChange {
  field: FeedField;
  before: string | number | null;
  after: string | number | null;
}

export function diffFields(before: MeasureFields, after: MeasureFields): FieldChange[] {
  const a = fieldsOf(before);
  const b = fieldsOf(after);
  return FEED_FIELDS.filter((f) => a[f] !== b[f]).map((f) => ({ field: f, before: a[f], after: b[f] }));
}

export interface OrgMeasure extends MeasureFields {
  id: number;
  code: string;
  feed_code: string | null;
  feed_revision: number;
}

export interface FeedUpdate {
  code: string;
  /** new: not in the workspace; changed: the feed differs from the workspace copy; withdrawn: removed from the feed. */
  kind: 'new' | 'changed' | 'withdrawn';
  revision: number;
  /** Workspace measure this update touches, if any. */
  measureId: number | null;
  before: (MeasureFields & { code: string }) | null;
  after: FeedMeasure | null;
  changes: FieldChange[];
  /** A `new` update that adopts an existing custom measure with the same code. */
  adopts: boolean;
}

/**
 * What the feed would change in a workspace. A workspace has "seen" a feed revision once it
 * accepted, ignored or locally edited that measure at that revision; seen revisions are not re-offered.
 */
export function pendingUpdates(org: OrgMeasure[], feed: FeedMeasure[], dismissed: Map<string, number>): FeedUpdate[] {
  const linked = new Map<string, OrgMeasure>();
  const unlinked = new Map<string, OrgMeasure>();
  for (const m of org) {
    if (m.feed_code) linked.set(m.feed_code.toLowerCase(), m);
    else unlinked.set(m.code.toLowerCase(), m);
  }
  const out: FeedUpdate[] = [];
  for (const f of feed) {
    const key = f.code.toLowerCase();
    const mine = linked.get(key);
    if (f.status === 'withdrawn') {
      if (mine && mine.feed_revision < f.revision)
        out.push({ code: f.code, kind: 'withdrawn', revision: f.revision, measureId: mine.id, before: mine, after: f, changes: [], adopts: false });
      continue;
    }
    if (mine) {
      if (mine.feed_revision >= f.revision) continue;
      const changes = diffFields(mine, f);
      if (changes.length)
        out.push({ code: f.code, kind: 'changed', revision: f.revision, measureId: mine.id, before: mine, after: f, changes, adopts: false });
      continue;
    }
    if ((dismissed.get(key) ?? 0) >= f.revision) continue;
    const clash = unlinked.get(key);
    out.push({
      code: f.code,
      kind: 'new',
      revision: f.revision,
      measureId: clash?.id ?? null,
      before: clash ?? null,
      after: f,
      changes: clash ? diffFields(clash, f) : [],
      adopts: !!clash,
    });
  }
  const order = { changed: 0, new: 1, withdrawn: 2 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.code.localeCompare(b.code));
}

/** Result of merging a validated feed document into the global feed library. */
export interface MergePlan {
  insert: FeedMeasureInput[];
  update: { code: string; fields: FeedMeasureInput; revision: number }[];
  withdraw: { code: string; revision: number }[];
}

export function planMerge(current: FeedMeasure[], incoming: FeedMeasureInput[]): MergePlan {
  const byCode = new Map(current.map((m) => [m.code.toLowerCase(), m]));
  const plan: MergePlan = { insert: [], update: [], withdraw: [] };
  const seen = new Set<string>();
  for (const m of incoming) {
    const key = m.code.toLowerCase();
    seen.add(key);
    const cur = byCode.get(key);
    if (!cur) plan.insert.push(m);
    else if (cur.status === 'withdrawn' || diffFields(cur, m).length) plan.update.push({ code: cur.code, fields: m, revision: cur.revision + 1 });
  }
  for (const cur of current)
    if (cur.status === 'active' && !seen.has(cur.code.toLowerCase())) plan.withdraw.push({ code: cur.code, revision: cur.revision + 1 });
  return plan;
}

// ── Federal Register notices ───────────────────────────────────────────

export interface Notice {
  external_id: string;
  title: string;
  url: string;
  doc_type: string;
  agencies: string;
  abstract: string;
  published_on: string;
  effective_on: string | null;
}

export const FR_AGENCIES = [
  'trade-representative-office-of-united-states',
  'u-s-customs-and-border-protection',
  'industry-and-security-bureau',
  'executive-office-of-the-president',
];

export function federalRegisterUrl(perPage = 20): string {
  const q = new URLSearchParams();
  q.set('per_page', String(perPage));
  q.set('order', 'newest');
  q.set('conditions[term]', 'tariff');
  for (const a of FR_AGENCIES) q.append('conditions[agencies][]', a);
  for (const t of ['RULE', 'PRORULE', 'NOTICE', 'PRESDOCU']) q.append('conditions[type][]', t);
  for (const f of ['document_number', 'title', 'html_url', 'publication_date', 'effective_on', 'type', 'abstract', 'agencies'])
    q.append('fields[]', f);
  return `https://www.federalregister.gov/api/v1/documents.json?${q.toString()}`;
}

const frDoc = z.object({
  document_number: z.string().regex(/^[\w-]{3,40}$/),
  title: z.string().min(1),
  html_url: z.string().regex(/^https:\/\/www\.federalregister\.gov\/\S+$/),
  publication_date: date,
  effective_on: date.nullable().optional(),
  type: z.string().optional(),
  abstract: z.string().nullable().optional(),
  agencies: z.array(z.object({ name: z.string().optional(), raw_name: z.string().optional() })).optional(),
});

/** Parse a Federal Register API response. Malformed entries are skipped, not fatal. */
export function parseFederalRegister(input: unknown): Notice[] {
  const results = (input as { results?: unknown })?.results;
  if (!Array.isArray(results)) throw new Error('Federal Register response had no results list');
  const out: Notice[] = [];
  for (const r of results) {
    const p = frDoc.safeParse(r);
    if (!p.success) continue;
    const d = p.data;
    out.push({
      external_id: d.document_number,
      title: d.title.slice(0, 400),
      url: d.html_url,
      doc_type: (d.type ?? '').slice(0, 40),
      agencies: (d.agencies ?? []).map((a) => a.name ?? a.raw_name ?? '').filter(Boolean).join('; ').slice(0, 300),
      abstract: (d.abstract ?? '').slice(0, 700),
      published_on: d.publication_date,
      effective_on: d.effective_on ?? null,
    });
  }
  return out;
}
