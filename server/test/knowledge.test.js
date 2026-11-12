// Administrator story 11: access control and validation for /api/knowledge.
// Nothing here reaches Supabase, so it runs offline.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

const notConfigured = { skip: Boolean(process.env.SUPABASE_URL) && 'SUPABASE_URL is set' };

describe('knowledge base management API', () => {
  let t;
  let admin;
  before(async () => {
    t = await startTestServer();
    admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR);
  });
  after(() => t.close());

  const calls = [
    ['GET', '/api/knowledge/sources'],
    ['POST', '/api/knowledge/reload', {}],
    ['POST', '/api/knowledge/remove', { sourceKey: 'file:a.txt' }],
    ['POST', '/api/knowledge/clear', { confirm: 'CLEAR' }],
  ];

  it('asks anonymous visitors to log in', async () => {
    const c = t.client();
    for (const [method, path, body] of calls) assert.equal((await c.raw(method, path, body)).status, 401, path);
  });

  it('forbids End Users', async () => {
    const c = t.client();
    await c.loginAs(t.db, ROLES.END_USER, 'kb-end-user');
    for (const [method, path, body] of calls) assert.equal((await c.raw(method, path, body)).status, 403, path);
  });

  it('lets Administrators and Developers in', notConfigured, async () => {
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'kb-dev');
    for (const c of [admin, dev]) {
      const res = await c.get('/api/knowledge/sources');
      assert.equal(res.status, 503); // allowed through; Supabase just isn't configured in tests
      assert.match(res.body.error, /SUPABASE_URL/);
    }
  });

  it('refuses to clear without the typed confirmation', async () => {
    for (const body of [{}, { confirm: 'clear' }, { confirm: true }]) {
      const res = await admin.post('/api/knowledge/clear', body);
      assert.equal(res.status, 400);
      assert.match(res.body.error, /CLEAR/);
    }
  });

  it('requires a sourceKey to remove a source', async () => {
    for (const body of [{}, { sourceKey: '' }, { sourceKey: 42 }]) {
      assert.equal((await admin.post('/api/knowledge/remove', body)).status, 400);
    }
  });

  it('rejects a malformed sourceKey when reloading', async () => {
    assert.equal((await admin.post('/api/knowledge/reload', { sourceKey: 42 })).status, 400);
  });
});
