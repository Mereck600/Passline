// Micro-benchmark: uncached catalog evaluation cost (worst case right after a write).
import { openDb } from '../src/db/db.js';
import { Repo } from '../src/repo/repo.js';
import { evaluateCatalog, summarize } from '../src/services/ledger.js';
import { mapCatalog } from '../src/domain/csv.js';

const N = Number(process.argv[2] ?? 5000);
const repo = new Repo(openDb(':memory:'));
const { orgId } = repo.createOrgWithOwner('Bench', 'B', 'b@b.test', 'x');
const origins = ['CN', 'VN', 'MX', 'IN', 'TW', 'MY'];
const hts = ['7318152065', '8536200040', '8544493080', '9403200090', '7616995190'];
const csv = ['sku,hts,origin,unit value,unit price,annual units', ...Array.from({ length: N }, (_, i) => `S${i},${hts[i % 5]},${origins[i % 6]},${(1 + (i % 90)).toFixed(2)},${(3 + (i % 90)).toFixed(2)},${100 + i}`)].join('\n');
repo.upsertProducts(orgId, mapCatalog(csv).rows);
const org = repo.org(orgId)!;
const times: number[] = [];
for (let i = 0; i < 30; i++) {
  repo.bump(orgId); // force a cache miss, as a write would
  const t = performance.now();
  summarize(evaluateCatalog(repo, org, '2026-12-15'), '2026-12-15');
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ skus: N, uncached_ms_p50: +times[15]!.toFixed(1), uncached_ms_p95: +times[28]!.toFixed(1) }));
const t = performance.now();
for (let i = 0; i < 1000; i++) evaluateCatalog(repo, org, '2026-12-15');
console.log(JSON.stringify({ cached_us_per_call: +(((performance.now() - t) / 1000) * 1000).toFixed(1) }));
