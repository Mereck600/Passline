import { buildApp } from './app.js';
import { transportFromEnv } from './services/email.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const dbFile = process.env.DATABASE_FILE ?? './data/passline.db';
const production = process.env.NODE_ENV === 'production';

const app = await buildApp({
  dbFile,
  logger: process.env.LOG !== '0',
  secureCookies: production,
  feed: {
    url: process.env.RATE_FEED_URL || undefined,
    file: process.env.RATE_FEED_FILE || undefined,
    token: process.env.RATE_FEED_TOKEN || undefined,
    notices: process.env.FEED_NOTICES !== '0',
    intervalMinutes: Number(process.env.FEED_SYNC_MINUTES ?? 360),
  },
  email: {
    // log (default): emails are recorded in the outbox and logged, not delivered. ses: not connected yet.
    transport: transportFromEnv(process.env.EMAIL_TRANSPORT, { info: (o, m) => console.log(m, JSON.stringify(o)) }),
    from: process.env.EMAIL_FROM || undefined,
    baseUrl: process.env.APP_URL || `http://localhost:${port}`,
    flushIntervalMs: 30_000,
  },
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port, host });
