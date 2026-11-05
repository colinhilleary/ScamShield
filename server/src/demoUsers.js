import { findUserByUsername, createUser } from './users.js';
import { ROLES, ROLE_LABELS } from './roles.js';

const DEMO_USERS = [
  ['demo_enduser', ROLES.END_USER],
  ['demo_developer', ROLES.DEVELOPER],
  ['demo_admin', ROLES.ADMINISTRATOR],
];

/** Create one demo user per role for local development. Returns log lines. */
export async function createDemoUsers(db, { password = 'demo-pass-123', production = false } = {}) {
  if (production) throw new Error('Refusing to create demo users in production.');

  const lines = [];
  for (const [username, role] of DEMO_USERS) {
    const exists = Boolean(findUserByUsername(db, username));
    if (!exists) await createUser(db, { username, password, role });
    lines.push(`${exists ? 'Exists ' : 'Created'}  ${username} (${ROLE_LABELS[role]})`);
  }
  return lines;
}
