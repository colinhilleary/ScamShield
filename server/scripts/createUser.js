// Usage: npm run user:create -- --username jane --password "a long password" --role developer [--email a@b.com]
import { parseArgs } from 'node:util';

import { openAppDb } from '../src/db.js';
import { isRole } from '../src/roles.js';
import { createUser, findUserByUsername, validateNewUser } from '../src/users.js';

const { values } = parseArgs({
  options: {
    username: { type: 'string' },
    password: { type: 'string' },
    email: { type: 'string', default: '' },
    role: { type: 'string', default: 'end_user' },
  },
});

if (!isRole(values.role)) {
  console.error(`Unknown role "${values.role}". Use end_user, developer or administrator.`);
  process.exit(1);
}
const errors = validateNewUser({ username: values.username, password: values.password });
if (Object.keys(errors).length > 0) {
  console.error(Object.entries(errors).map(([field, msgs]) => `${field}: ${msgs.join(' ')}`).join('\n'));
  process.exit(1);
}

const db = openAppDb();

if (findUserByUsername(db, values.username)) {
  console.error(`A user named "${values.username}" already exists.`);
  process.exit(1);
}
await createUser(db, values);
console.log(`Created ${values.username} (${values.role}).`);
