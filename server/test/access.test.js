import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

describe('role-based access', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('keeps chat, scanner and quiz public', async () => {
    const c = t.client();
    assert.equal((await c.post('/api/chat/send', { message: 'hi' })).status, 200);
    assert.equal((await c.post('/api/scan', { text: 'hello' })).status, 200);
    assert.equal((await c.get('/api/quiz/questions')).status, 200);
  });

  it('asks anonymous visitors to log in for staff pages', async () => {
    const c = t.client();
    assert.equal((await c.get('/api/dev/prompts')).status, 401);
    assert.equal((await c.get('/api/dashboard/logs')).status, 401);
  });

  it('forbids End Users from staff pages', async () => {
    const c = t.client();
    await c.loginAs(t.db, ROLES.END_USER);
    assert.equal((await c.get('/api/dev/prompts')).status, 403);
    assert.equal((await c.get('/api/dashboard/logs')).status, 403);
  });

  it('lets Developers into developer tools only', async () => {
    const c = t.client();
    await c.loginAs(t.db, ROLES.DEVELOPER);
    assert.equal((await c.get('/api/dev/prompts')).status, 200);
    assert.equal((await c.get('/api/dashboard/logs')).status, 403);
  });

  it('lets Administrators into the dashboard only', async () => {
    const c = t.client();
    await c.loginAs(t.db, ROLES.ADMINISTRATOR);
    assert.equal((await c.get('/api/dashboard/logs')).status, 200);
    assert.equal((await c.get('/api/dev/prompts')).status, 403);
  });

  it('returns 404 JSON for unknown API routes', async () => {
    const res = await t.client().get('/api/nope');
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
  });
});
