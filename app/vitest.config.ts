import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 15000,
    // light-my-request (fastify.inject) require()s the ESM-only `cookie@2`;
    // Node < 20.19 needs this flag to allow require(esm).
    execArgv: ['--experimental-require-module', '--no-warnings'],
  },
});
