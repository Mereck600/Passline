// Load test: boots the production build on a fresh DB, seeds a 5,000-SKU workspace with a
// published schedule, then hammers the hot pages with autocannon.
// Usage: npm run build && npm run stress  [-- --skus 5000 --duration 10 --connections 50]
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import autocannon from 'autocannon';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const SKUS = arg('skus', 5000);
const DURATION = arg('duration', 10);
const CONNECTIONS = arg('connections', 50);
const PORT = 4300;
const BASE = `http://127.0.0.1:${PORT}`;

rmSync('data/stress', { recursive: true, force: true });
mkdirSync('data/stress', { recursive: true });
const server = spawn(process.execPath, ['dist/server.js'], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', LOG: '0', DATABASE_FILE: 'data/stress/stress.db' },
  stdio: ['ignore', 'inherit', 'inherit'],
});

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const jar = {};
const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { redirect: 'manual', ...opts, headers: { cookie: cookieHeader(), ...(opts.headers || {}) } });
  for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
  return res;
}
const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const csrfOf = (html) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1];

function catalogCsv(n) {
  const origins = ['CN', 'VN', 'MX', 'IN', 'TW', 'MY', 'KR', 'CA', 'US', 'KH'];
  const hts = ['7318152065', '8536200040', '8544493080', '9403200090', '7616995190', '8481801095', '6110202079', '3926909985', '8467210010', '4015191010'];
  const rows = ['sku,description,hts,origin,unit value,unit price,annual units'];
  for (let i = 0; i < n; i++) {
    const v = 1 + (i % 200) * 0.73;
    rows.push(`SKU-${String(i).padStart(6, '0')},Load test item ${i},${hts[i % hts.length]},${origins[i % origins.length]},${v.toFixed(2)},${(v * 2.4).toFixed(2)},${100 + (i % 900)}`);
  }
  return rows.join('\n');
}

function run(title, path, extra = {}) {
  return new Promise((resolve) => {
    autocannon({ url: BASE + path, connections: CONNECTIONS, duration: DURATION, headers: { cookie: cookieHeader() }, ...extra }, (err, r) => {
      if (err) throw err;
      const row = {
        endpoint: title, path,
        'req/s': Math.round(r.requests.average),
        'p50 ms': r.latency.p50, 'p97.5 ms': r.latency.p97_5, 'p99 ms': r.latency.p99, 'max ms': r.latency.max,
        'non-2xx': r.non2xx, errors: r.errors, timeouts: r.timeouts,
        'MB/s': +(r.throughput.average / 1e6).toFixed(1),
      };
      console.log(row);
      resolve(row);
    });
  });
}

try {
  await waitUp();
  await req('/signup');
  let r = await req('/signup', form({ _csrf: jar.pl_c, org: 'Load Test Co', name: 'Load', email: 'load@test.example', password: 'load-test-password' }));
  if (r.status !== 303) throw new Error('signup failed ' + r.status);
  const csrf = csrfOf(await (await req('/app')).text());
  const t0 = performance.now();
  r = await req('/app/catalog/import', form({ _csrf: csrf, csv: catalogCsv(SKUS) }));
  const importMs = Math.round(performance.now() - t0);
  if (r.status !== 303) throw new Error('import failed ' + r.status + ' ' + (await r.text()).slice(0, 300));
  const t1 = performance.now();
  r = await req('/app/schedules/draft', form({ _csrf: csrf, effective_date: '2026-06-01', pass_through: '100' }));
  const draftMs = Math.round(performance.now() - t1);
  const sid = /schedules\/(\d+)/.exec(r.headers.get('location'))[1];
  await req(`/app/schedules/${sid}/publish`, form({ _csrf: csrf }));
  const token = /\/n\/([A-Za-z0-9_-]+)/.exec(await (await req(`/app/schedules/${sid}`)).text())[1];
  console.log({ skus: SKUS, importMs, draftMs, connections: CONNECTIONS, durationSec: DURATION });

  const results = [];
  results.push(await run('health', '/healthz'));
  results.push(await run('landing', '/', { headers: {} }));
  results.push(await run('overview (5k SKU eval)', '/app'));
  results.push(await run('catalog page 1', '/app/catalog'));
  results.push(await run('catalog drift filter', '/app/catalog?status=drift'));
  results.push(await run('customer notice (gzip)', `/n/${token}`, { headers: { 'accept-encoding': 'gzip' } }));
  results.push(await run('customer notice (identity)', `/n/${token}`, { headers: {} }));
  results.push(await run('static css', '/static/app.css', { headers: {} }));
  // Mixed write load: concurrent SKU edits through the real form handler.
  const sku1 = await req('/app/catalog?q=SKU-000001');
  const pid = /\/app\/catalog\/(\d+)/.exec(await sku1.text())[1];
  results.push(await run('write: update SKU', `/app/catalog/${pid}`, {
    method: 'POST',
    headers: { cookie: cookieHeader(), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, sku: 'SKU-000001', description: 'edited', hts: '8536200040', origin: 'VN', unit_value_cents: '1.73', unit_price_cents: '4.15', annual_units: '101' }).toString(),
  }));
  writeFileSync('data/stress/results.json', JSON.stringify({ skus: SKUS, importMs, draftMs, connections: CONNECTIONS, duration: DURATION, results }, null, 2));
  console.table(results.map(({ path, ...r }) => r));
} finally {
  server.kill();
}
