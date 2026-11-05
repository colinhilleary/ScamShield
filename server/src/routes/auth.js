import { Router } from 'express';

import { DUMMY_HASH, rateLimit, verifyPassword } from '../auth.js';
import { createUser, findUserByUsername, publicUser, validateNewUser } from '../users.js';

export function authRoutes({ db, sessions, limit }) {
  const router = Router();
  const limiter = rateLimit(limit);

  router.get('/me', (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  // Public sign-up always creates an End User. Any `role` in the body is ignored;
  // Developers and Administrators are created from the command line (npm run user:create).
  router.post('/signup', limiter, async (req, res) => {
    const { username = '', email = '', password = '', password2 } = req.body ?? {};
    const trimmed = String(username).trim();

    const errors = validateNewUser({ username: trimmed, password: String(password), password2 });
    if (!errors.username && findUserByUsername(db, trimmed)) {
      errors.username = ['A user with that username already exists.'];
    }
    if (Object.keys(errors).length > 0) return res.status(400).json({ errors });

    const user = await createUser(db, { username: trimmed, email: String(email).trim(), password: String(password) });
    sessions.start(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  router.post('/login', limiter, async (req, res) => {
    const { username = '', password = '' } = req.body ?? {};
    const user = findUserByUsername(db, String(username).trim());
    const ok = await verifyPassword(String(password), user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) {
      return res.status(401).json({ error: 'Please enter a correct username and password.' });
    }
    sessions.start(res, user.id);
    res.json({ user: publicUser(user) });
  });

  router.post('/logout', (req, res) => {
    sessions.end(req, res);
    res.json({ user: null });
  });

  return router;
}
