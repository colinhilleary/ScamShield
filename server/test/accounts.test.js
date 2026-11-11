import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { ROLES } from '../src/roles.js';
import { createUser, findUserByUsername } from '../src/users.js';
import { PASSWORD, startTestServer } from './helpers.js';

describe('sign up', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('creates an End User and logs them in', async () => {
    const c = t.client();
    const res = await c.post('/api/auth/signup', { username: 'newperson', email: 'n@example.com', password: 'a-strong-pass-77', password2: 'a-strong-pass-77' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, ROLES.END_USER);
    assert.equal((await c.get('/api/auth/me')).body.user.username, 'newperson');
  });

  it('cannot choose a role', async () => {
    const res = await t.client().post('/api/auth/signup', { username: 'sneaky', password: 'a-strong-pass-77', password2: 'a-strong-pass-77', role: ROLES.ADMINISTRATOR });
    assert.equal(res.status, 201);
    assert.equal(findUserByUsername(t.db, 'sneaky').role, ROLES.END_USER);
  });

  it('rejects weak or mismatched passwords', async () => {
    const c = t.client();
    assert.ok((await c.post('/api/auth/signup', { username: 'weak1', password: 'short', password2: 'short' })).body.errors.password);
    assert.ok((await c.post('/api/auth/signup', { username: 'weak2', password: '123456789', password2: '123456789' })).body.errors.password);
    assert.ok((await c.post('/api/auth/signup', { username: 'weak3', password: 'a-strong-pass-77', password2: 'different-pass-1' })).body.errors.password2);
  });

  it('rejects a duplicate username, ignoring case', async () => {
    await createUser(t.db, { username: 'Taken', password: PASSWORD });
    const res = await t.client().post('/api/auth/signup', { username: 'taken', password: 'a-strong-pass-77', password2: 'a-strong-pass-77' });
    assert.equal(res.status, 400);
    assert.ok(res.body.errors.username);
  });
});

describe('log in and out', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('logs in and out', async () => {
    await createUser(t.db, { username: 'alice', password: PASSWORD });
    const c = t.client();
    const login = await c.post('/api/auth/login', { username: 'alice', password: PASSWORD });
    assert.equal(login.status, 200);
    assert.equal((await c.get('/api/auth/me')).body.user.username, 'alice');

    await c.post('/api/auth/logout');
    assert.equal((await c.get('/api/auth/me')).body.user, null);
  });

  it('rejects a wrong password and an unknown user the same way', async () => {
    await createUser(t.db, { username: 'bob', password: PASSWORD });
    const wrong = await t.client().post('/api/auth/login', { username: 'bob', password: 'nope-nope-nope' });
    const unknown = await t.client().post('/api/auth/login', { username: 'nobody', password: PASSWORD });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
  });

  it('stores only a hash, never the password', async () => {
    await createUser(t.db, { username: 'carol', password: PASSWORD });
    assert.ok(!findUserByUsername(t.db, 'carol').password_hash.includes(PASSWORD));
  });
});

describe('request hardening', () => {
  it('rate-limits repeated login attempts', async () => {
    const t = await startTestServer({ authLimit: { windowMs: 60_000, max: 2 } });
    const c = t.client();
    const attempt = () => c.post('/api/auth/login', { username: 'x', password: 'y' });
    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 429);
    await t.close();
  });

  it('rejects non-JSON writes and malformed JSON', async () => {
    const t = await startTestServer();
    const c = t.client();
    assert.equal((await c.raw('POST', '/api/chat/send', 'message=hi', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await c.raw('POST', '/api/chat/send', '{not json')).status, 400);
    await t.close();
  });

  it('refuses unknown roles', async () => {
    const t = await startTestServer();
    await assert.rejects(createUser(t.db, { username: 'x1', password: PASSWORD, role: 'superhero' }));
    await t.close();
  });
});
