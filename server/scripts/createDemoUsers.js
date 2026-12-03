// Usage: npm run user:demo [-- --password "something"]   (local development only)
import { parseArgs } from 'node:util';

import { openAppDb } from '../src/db.js';
import { createDemoUsers } from '../src/demoUsers.js';

const { values } = parseArgs({ options: { password: { type: 'string' } } });
const db = openAppDb();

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
