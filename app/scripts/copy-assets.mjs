import { cpSync } from 'node:fs';
cpSync('src/static', 'dist/static', { recursive: true });
