import { hashPassword } from './auth.js';
import { ROLES, ROLE_LABELS, isRole } from './roles.js';

const USERNAME_PATTERN = /^[\w.@+-]+$/;

/** Returns { field: [messages] } for anything invalid; empty object means valid. */
export function validateNewUser({ username, password, password2 }) {
  const errors = {};
  const add = (field, message) => (errors[field] ??= []).push(message);

  if (!username) add('username', 'This field is required.');
  else if (username.length < 3 || username.length > 150) add('username', 'Use 3 to 150 characters.');
  else if (!USERNAME_PATTERN.test(username)) {
    add('username', 'Use only letters, numbers and @ . + - _ characters.');
  }

  if (!password) add('password', 'This field is required.');
  else {
    if (password.length < 8) add('password', 'This password is too short. It must contain at least 8 characters.');
    if (/^\d+$/.test(password)) add('password', "This password can't be entirely numeric.");
    if (username && password.toLowerCase() === username.toLowerCase()) {
      add('password', 'The password is too similar to the username.');
    }
  }

  if (password2 !== undefined && password !== password2) {
    add('password2', "The two password fields didn't match.");
  }
  return errors;
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role],
  };
}

export function findUserByUsername(db, username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

/** Insert a user. Throws if the username is taken or the role is unknown. */
export async function createUser(db, { username, email = '', password, role = ROLES.END_USER }) {
  if (!isRole(role)) throw new Error(`Unknown role: ${role}`);
  const passwordHash = await hashPassword(password);
  const result = db
    .prepare('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(username, email, passwordHash, role);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
}
