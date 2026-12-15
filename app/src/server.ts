import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const dbFile = process.env.DATABASE_FILE ?? './data/passline.db';
const production = process.env.NODE_ENV === 'production';

const app = await buildApp({
  dbFile,
  logger: process.env.LOG !== '0',
  secureCookies: production,
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port, host });
