import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 14;
const KEY_LENGTH = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

// Checked when a username doesn't exist so a wrong username and a wrong password take the same time.
export const DUMMY_HASH = await hashPassword('not-a-real-password');

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

/**
 * Database-backed login sessions. The cookie holds only a random id; everything
 * else lives in the `sessions` table.
 */
export function createSessions(db, { secure = false } = {}) {
  const cookieOptions = (maxAgeSeconds) => ({
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: maxAgeSeconds * 1000,
  });
  // Prepared once: the session lookup runs on every API request.
  const findUser = db.prepare(
    `SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.id = ? AND sessions.expires_at > ?`,
  );
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const insertSession = db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');

  return {
    /** Express middleware: sets req.user to the signed-in user row, or null. */
    middleware(req, _res, next) {
      req.user = null;
      const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (id) req.user = findUser.get(id, Date.now()) ?? null;
      next();
    },

    start(res, userId) {
      deleteExpired.run(Date.now());
      const id = crypto.randomBytes(32).toString('base64url');
      const maxAge = SESSION_DAYS * 24 * 60 * 60;
      insertSession.run(id, userId, Date.now() + maxAge * 1000);
      res.cookie(SESSION_COOKIE, id, cookieOptions(maxAge));
    },

    end(req, res) {
      const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (id) deleteSession.run(id);
      res.clearCookie(SESSION_COOKIE, { path: '/' });
    },
  };
}

/**
 * Restrict a route to users whose role is one of `roles`.
 * Anonymous visitors get 401; signed-in users with the wrong role get 403.
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "You don't have access to this page." });
    }
    next();
  };
}

/** Tiny in-memory fixed-window limiter, used on login and signup. */
export function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
    }
    next();
  };
}
