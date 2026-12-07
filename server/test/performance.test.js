import assert from 'node:assert/strict';
import { it } from 'node:test';

import { openDb } from '../src/db.js';
import { createPerformanceStore } from '../src/performance.js';
import { ROLES } from '../src/roles.js';
import { ChatError } from '../src/services/chat.js';
import { startTestServer } from './helpers.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ENDPOINT = '/api/dashboard/performance';

it('imports the retained SQLite measurements into Supabase with stable deduplication keys', async (t) => {
  const db = openDb();
  t.after(() => db.close());
  const now = Date.UTC(2026, 11, 3, 12);
  db.exec(`CREATE TABLE api_performance (
    id INTEGER PRIMARY KEY, completed_at INTEGER, area TEXT, response_ms INTEGER,
    http_status INTEGER, retrieval_unavailable INTEGER
  )`);
  const insert = db.prepare(`
    INSERT INTO api_performance (completed_at, area, response_ms, http_status, retrieval_unavailable)
    VALUES (?, ?, ?, ?, ?)
  `);
  insert.run(now, 'chat', 100, 200, 1);
  insert.run(now - DAY_MS, 'chat', 200, 504, 0);
  insert.run(now - 31 * DAY_MS, 'chat', 300, 500, 0);

  const imported = [];
  const store = createPerformanceStore({ db: () => ({
    from(table) {
      assert.equal(table, 'scamshield_api_performance');
      return { async upsert(rows, options) {
        assert.deepEqual(options, { onConflict: 'legacy_key', ignoreDuplicates: true });
        imported.push(rows);
        return { error: null };
      } };
    },
  }) });
  await store.importLegacy(db, now);
  await store.importLegacy(db, now);
  assert.equal(imported.length, 2);
  assert.deepEqual(imported[0], imported[1]);
  assert.deepEqual(imported[0].map(({ completed_at, http_status, retrieval_unavailable }) =>
    [Date.parse(completed_at), http_status, retrieval_unavailable]), [[now, 200, true], [now - DAY_MS, 504, false]]);
  assert.notEqual(imported[0][0].legacy_key, imported[0][1].legacy_key);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM api_performance').get().total, 3);
});

it('saves completed responses to Supabase and serves its summary to administrators', async (t) => {
  t.mock.method(console, 'error', () => {});
  const recorded = [];
  const queryWindows = [];
  let rpcError = null;
  const metrics = { summary: { requests: 5, failures: 2, avgMs: 80, p95Ms: 120, retrievalFallbacks: 1 }, byArea: [], recentFailures: [] };
  const performanceStore = createPerformanceStore({ isEnabled: () => true, db: () => ({
    from(table) {
      assert.equal(table, 'scamshield_api_performance');
      return {
        async insert(sample) { recorded.push(sample); return { error: null }; },
        delete: () => ({ lt: async () => ({ error: null }) }),
      };
    },
    async rpc(name, params) {
      assert.equal(name, 'scamshield_performance_summary');
      queryWindows.push(Date.parse(params.p_as_of) - Date.parse(params.p_since));
      return { data: metrics, error: rpcError };
    },
  }) });
  const server = await startTestServer({
    performanceStore,
    // A matching passage, so the reply is asked for (grounded questions without one get a fixed reply instead).
    chatRetrieve: async (message) => (message === 'fallback'
      ? { passages: [], status: 'unavailable' }
      : { passages: [{ source_key: 'file:a.txt', title: 'A', source_url: '', content: 'A passage.' }], status: 'connected' }),
    chatReply: async (message) => {
      if (message === 'timeout') throw new ChatError(504, 'Timed out.');
      if (message === 'crash') throw new Error('Unexpected error.');
      return 'OK [1]';
    },
  });
  t.after(async () => {
    await server.close();
    server.db.close();
  });
  const guest = server.client();
  assert.equal((await guest.get(ENDPOINT)).status, 401);
  for (const role of [ROLES.END_USER, ROLES.DEVELOPER]) {
    const user = server.client();
    await user.loginAs(server.db, role);
    assert.equal((await user.get(ENDPOINT)).status, 403);
  }
  const admin = server.client();
  await admin.loginAs(server.db, ROLES.ADMINISTRATOR);
  assert.equal((await guest.get('/api/quiz/questions')).status, 200);
  for (const [message, status] of [['fallback', 200], ['success', 200], ['timeout', 504], ['crash', 500], ['', 400]]) {
    assert.equal((await guest.post('/api/chat/send', { message })).status, status);
  }

  const response = await admin.get(ENDPOINT);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(response.body.summary, metrics.summary);
  const chat = recorded.filter((row) => row.area === 'chat');
  assert.deepEqual(chat.map(({ http_status, retrieval_unavailable }) => [http_status, retrieval_unavailable]),
    [[200, true], [200, false], [504, false], [500, false], [400, false]]);
  assert.ok(chat.every(({ response_ms }) => Number.isInteger(response_ms) && response_ms >= 0));
  assert.equal(recorded.filter(({ area }) => area === 'quiz').length, 1);
  assert.equal(recorded.some(({ area }) => area === 'dashboard'), false);
  const refreshed = await admin.get(`${ENDPOINT.toUpperCase()}/?days=1`);
  assert.equal(refreshed.body.days, 1);
  assert.deepEqual(queryWindows, [7 * DAY_MS, DAY_MS]);
  rpcError = { code: 'PGRST202', message: 'missing function' };
  const unavailable = await admin.get(ENDPOINT);
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.body.error, /isn't set up for this feature/);
});
