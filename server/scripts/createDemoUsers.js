// Usage: npm run user:demo [-- --password "something"]   (local development only)
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { openDb } from '../src/db.js';
import { createDemoUsers } from '../src/demoUsers.js';

const { values } = parseArgs({ options: { password: { type: 'string' } } });
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = openDb(process.env.DATABASE_PATH || path.join(serverDir, 'data', 'scamshield.sqlite'));

try {
  const lines = await createDemoUsers(db, {
    password: values.password,
    production: process.env.NODE_ENV === 'production',
  });
  console.log(lines.join('\n'));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
