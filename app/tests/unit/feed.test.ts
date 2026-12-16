import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import {
  parseFeedDocument, planMerge, pendingUpdates, parseFederalRegister, federalRegisterUrl, diffFields,
  type FeedMeasure, type FeedMeasureInput, type OrgMeasure,
} from '../../src/domain/feed.js';
import { MEASURE_LIBRARY } from '../../src/db/seed.js';
import { MIGRATIONS } from '../../src/db/schema.js';
import { migrate } from '../../src/db/db.js';
import { describeChanges } from '../../src/services/feed.js';

const doc = (measures: unknown[]) => ({ format: 'passline-rate-feed', version: 1, measures });
const base = { ...MEASURE_LIBRARY[0]! } as FeedMeasureInput;
const asFeed = (m: FeedMeasureInput, revision = 1, status: 'active' | 'withdrawn' = 'active'): FeedMeasure => ({ ...m, revision, status, updated_at: '' });
const asOrg = (m: FeedMeasureInput, id: number, feed_revision = 1, linked = true): OrgMeasure => ({
  ...m, id, feed_code: linked ? m.code : null, feed_revision,
});

describe('parseFeedDocument', () => {
  it('accepts the built-in library and normalises fields', () => {
    const r = parseFeedDocument(doc(MEASURE_LIBRARY));
    expect(r.ok).toBe(true);
    const messy = parseFeedDocument(doc([{ ...base, hts_prefixes: '7318.15, 8471 ', origins: 'cn, vn', refundable: true, excluded_by: ' Section 232 ,' }]));
    expect(messy.ok && messy.doc.measures[0]).toMatchObject({ hts_prefixes: '731815,8471', origins: 'CN,VN', refundable: 1, excluded_by: 'Section 232' });
  });

  it('fills optional fields with defaults', () => {
    const r = parseFeedDocument(doc([{ code: 'X-1', name: 'X', authority: 'Section 301', rate_bp: 100, effective_from: '2027-01-01' }]));
    expect(r.ok && r.doc.measures[0]).toEqual({
      code: 'X-1', name: 'X', authority: 'Section 301', rate_bp: 100, hts_prefixes: '', origins: '*', excluded_by: '',
      effective_from: '2027-01-01', effective_to: null, refundable: 0, source_url: '', notes: '',
    });
  });

  it('rejects the whole document when any measure is invalid, with a readable reason', () => {
    const cases: [unknown, RegExp][] = [
      [{ format: 'other', version: 1, measures: [base] }, /format/],
      [doc([]), /lists no measures/],
      [doc([base, { ...base, rate_bp: 12.5 }]), /measures\.1\.rate_bp/],
      [doc([{ ...base, effective_from: '2026-02-30' }]), /effective_from: must be a date/],
      [doc([{ ...base, effective_to: '2001-01-01' }]), /on or after effective_from/],
      [doc([{ ...base, origins: 'China' }]), /two-letter/],
      [doc([{ ...base, hts_prefixes: '7' }]), /2–10 digits/],
      [doc([{ ...base, source_url: 'javascript:alert(1)' }]), /http\(s\) URL/],
      [doc([base, { ...base, code: base.code.toLowerCase() }]), /appears more than once/],
      ['not an object', /document/],
    ];
    for (const [input, re] of cases) {
      const r = parseFeedDocument(input);
      expect(r.ok, String(re)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(re);
    }
  });
});

describe('planMerge', () => {
  it('inserts new codes, bumps the revision of changed ones and withdraws missing ones once', () => {
    const current = [asFeed(base, 3), asFeed({ ...base, code: 'GONE' }, 1), asFeed({ ...base, code: 'SAME' }, 2)];
    const plan = planMerge(current, [{ ...base, rate_bp: 9999 }, { ...base, code: 'SAME' }, { ...base, code: 'NEW' }]);
    expect(plan.insert.map((m) => m.code)).toEqual(['NEW']);
    expect(plan.update).toEqual([{ code: base.code, fields: { ...base, rate_bp: 9999 }, revision: 4 }]);
    expect(plan.withdraw).toEqual([{ code: 'GONE', revision: 2 }]);
    const again = planMerge([asFeed({ ...base, code: 'GONE' }, 2, 'withdrawn')], []);
    expect(again.withdraw).toEqual([]);
  });

  it('reactivates a withdrawn measure that returns, even unchanged', () => {
    const plan = planMerge([asFeed(base, 2, 'withdrawn')], [base]);
    expect(plan.update).toEqual([{ code: base.code, fields: base, revision: 3 }]);
  });
});

describe('pendingUpdates', () => {
  it('offers changed, new and withdrawn measures', () => {
    const feed = [asFeed({ ...base, rate_bp: 5000 }, 2), asFeed({ ...base, code: 'NEW' }), asFeed({ ...base, code: 'OLD' }, 2, 'withdrawn')];
    const org = [asOrg(base, 1, 1), asOrg({ ...base, code: 'OLD' }, 2, 1)];
    const u = pendingUpdates(org, feed, new Map());
    expect(u.map((x) => [x.kind, x.code])).toEqual([['changed', base.code], ['new', 'NEW'], ['withdrawn', 'OLD']]);
    expect(u[0]!.changes).toEqual([{ field: 'rate_bp', before: base.rate_bp, after: 5000 }]);
    expect(u[0]!.measureId).toBe(1);
  });

  it('skips revisions the workspace has already seen, and unchanged measures', () => {
    const feed = [asFeed({ ...base, rate_bp: 5000 }, 2), asFeed({ ...base, code: 'NEW' }, 4), asFeed({ ...base, code: 'EQ' }, 7)];
    const org = [asOrg({ ...base, rate_bp: 1234 }, 1, 2), asOrg({ ...base, code: 'EQ' }, 2, 0)];
    expect(pendingUpdates(org, feed, new Map([['new', 4]]))).toEqual([]);
    expect(pendingUpdates(org, feed, new Map([['new', 3]])).map((x) => x.code)).toEqual(['NEW']);
  });

  it('never touches custom measures, but offers to adopt one that shares a feed code', () => {
    const feed = [asFeed({ ...base, rate_bp: 4000 })];
    const custom = [asOrg({ ...base, code: 'MINE' }, 1, 0, false), asOrg(base, 2, 0, false)];
    const [u, ...rest] = pendingUpdates(custom, feed, new Map());
    expect(rest).toEqual([]);
    expect(u).toMatchObject({ kind: 'new', adopts: true, measureId: 2 });
    expect(u!.changes.map((c) => c.field)).toEqual(['rate_bp']);
  });

  it('matches codes case-insensitively', () => {
    const feed = [asFeed({ ...base, code: base.code.toLowerCase(), rate_bp: 1 }, 2)];
    expect(pendingUpdates([asOrg(base, 1, 1)], feed, new Map())[0]!.kind).toBe('changed');
  });
});

describe('describeChanges', () => {
  it('summarises rate and date changes for the activity log', () => {
    const c = diffFields(base, { ...base, rate_bp: 1500, effective_to: '2027-01-01', notes: 'x' });
    expect(describeChanges(c)).toBe('rate 25% → 15%, end open → 2027-01-01, notes changed');
  });
});

describe('Federal Register parsing', () => {
  it('builds a filtered query URL', () => {
    const u = new URL(federalRegisterUrl(5));
    expect(u.host).toBe('www.federalregister.gov');
    expect(u.searchParams.get('per_page')).toBe('5');
    expect(u.searchParams.getAll('conditions[agencies][]')).toContain('trade-representative-office-of-united-states');
  });

  it('keeps valid documents and skips malformed or unsafe ones', () => {
    const ok = {
      document_number: '2026-25497', title: 'Notice of Action', html_url: 'https://www.federalregister.gov/documents/2026/12/15/x',
      publication_date: '2026-12-15', effective_on: null, type: 'Notice', abstract: null,
      agencies: [{ name: 'Trade Representative, Office of United States' }, { raw_name: 'CBP' }],
    };
    const notices = parseFederalRegister({
      results: [ok, { ...ok, document_number: 'x2', html_url: 'javascript:alert(1)' }, { ...ok, publication_date: 'soon' }, 42],
    });
    expect(notices).toEqual([{
      external_id: '2026-25497', title: 'Notice of Action', url: ok.html_url, doc_type: 'Notice',
      agencies: 'Trade Representative, Office of United States; CBP', abstract: '', published_on: '2026-12-15', effective_on: null,
    }]);
    expect(() => parseFederalRegister({ error: 'x' })).toThrow(/no results/);
  });
});

describe('migration', () => {
  it('links existing library measures to the feed and leaves custom ones alone', () => {
    const db = new Database(':memory:');
    db.exec(MIGRATIONS[0]!);
    db.pragma('user_version = 1');
    db.prepare(`INSERT INTO orgs (name) VALUES ('Old Co')`).run();
    const ins = db.prepare(`INSERT INTO measures (org_id, code, name, authority, rate_bp, effective_from) VALUES (1, ?, 'n', 'a', 100, '2020-01-01')`);
    ins.run('S122-GLOBAL');
    ins.run('MY-OWN');
    migrate(db);
    const rows = db.prepare('SELECT code, feed_code, feed_revision FROM measures ORDER BY code').all();
    expect(rows).toEqual([
      { code: 'MY-OWN', feed_code: null, feed_revision: 0 },
      { code: 'S122-GLOBAL', feed_code: 'S122-GLOBAL', feed_revision: 0 },
    ]);
    expect(db.prepare('SELECT feed_mode FROM orgs').get()).toEqual({ feed_mode: 'review' });
  });
});
