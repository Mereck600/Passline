// Starts the app against a fresh throwaway database for end-to-end tests.
import { rmSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
const dir = 'data/e2e';
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
  stdio: 'inherit',
  // No network in tests: no scheduled feed checks, no Federal Register calls; the feed is a file the tests write.
  env: { ...process.env, DATABASE_FILE: `${dir}/e2e.db`, FEED_SYNC_MINUTES: '0', FEED_NOTICES: '0', RATE_FEED_FILE: `${dir}/feed.json` },
});
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
