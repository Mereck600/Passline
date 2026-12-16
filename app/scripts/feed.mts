/**
 * Rate feed curation tool.
 *
 *   npm run feed -- export <out.json>          Write the built-in library as a feed file to start curating from.
 *   npm run feed -- validate <feed.json>       Check a feed file exactly as the server will. Exit 1 if it would be rejected.
 *   npm run feed -- diff <old.json> <new.json> Show what publishing <new> would add, change or withdraw.
 *
 * Typical release: edit a copy of the live feed, validate it, diff it against the live one, have a
 * second person review the diff and the cited sources, then publish it to RATE_FEED_URL.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MEASURE_LIBRARY } from '../src/db/seed.ts';
import { FEED_FORMAT, parseFeedDocument, planMerge, diffFields, type FeedMeasure, type FeedMeasureInput } from '../src/domain/feed.ts';
import { describeChanges } from '../src/services/feed.ts';

const [cmd, a, b] = process.argv.slice(2);

function load(file: string): FeedMeasureInput[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`${file}: ${(e as Error).message}`);
  }
  const r = parseFeedDocument(raw);
  if (!r.ok) fail(`${file} would be rejected: ${r.error}`);
  return r.doc.measures;
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

switch (cmd) {
  case 'export': {
    if (!a) fail('usage: feed export <out.json>');
    const doc = { format: FEED_FORMAT, version: 1, generated_at: new Date().toISOString(), measures: MEASURE_LIBRARY };
    writeFileSync(a, JSON.stringify(doc, null, 2) + '\n');
    console.log(`Wrote ${MEASURE_LIBRARY.length} measures to ${a}`);
    break;
  }
  case 'validate': {
    if (!a) fail('usage: feed validate <feed.json>');
    const ms = load(a);
    const missingSource = ms.filter((m) => !m.source_url).map((m) => m.code);
    console.log(`OK: ${ms.length} measures.`);
    if (missingSource.length) console.log(`Warning: no source URL on ${missingSource.join(', ')}. Customers see the source on notices.`);
    break;
  }
  case 'diff': {
    if (!a || !b) fail('usage: feed diff <old.json> <new.json>');
    const before = load(a).map((m): FeedMeasure => ({ ...m, status: 'active', revision: 1, updated_at: '' }));
    const after = load(b);
    const plan = planMerge(before, after);
    const old = new Map(before.map((m) => [m.code.toLowerCase(), m]));
    for (const m of plan.insert) console.log(`+ ${m.code}  ${m.name}  ${m.rate_bp / 100}% from ${m.effective_from}`);
    for (const u of plan.update) console.log(`~ ${u.code}  ${describeChanges(diffFields(old.get(u.code.toLowerCase())!, u.fields))}`);
    for (const w of plan.withdraw) console.log(`- ${w.code}  withdrawn (workspaces are asked to remove it)`);
    const n = plan.insert.length + plan.update.length + plan.withdraw.length;
    console.log(n ? `\n${plan.insert.length} new, ${plan.update.length} changed, ${plan.withdraw.length} withdrawn.` : 'No changes.');
    break;
  }
  default:
    fail('usage: feed <export|validate|diff> …');
}
