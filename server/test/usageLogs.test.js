// Usage logs (Administrator story 12): recording chat questions and the dashboard summary.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { openDb } from '../src/db.js';
import { ROLES } from '../src/roles.js';
import { createUser } from '../src/users.js';
import { getUsageLogs, logChatQuery } from '../src/usageLogs.js';
import { startTestServer } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const entry = (overrides = {}) => ({ userId: null, responseMs: 100, httpStatus: 200, retrievalStatus: 'connected', sourceCount: 1, messageLength: 20, ...overrides });

describe('logChatQuery and getUsageLogs', () => {
  it('summarises totals, average, 95th percentile and errors', () => {
    const db = openDb(':memory:');
    for (const ms of [10, 20, 30, 40, 50, 60, 70, 80, 90, 1000]) logChatQuery(db, entry({ responseMs: ms }));
    logChatQuery(db, entry({ responseMs: 5, httpStatus: 503, retrievalStatus: 'unavailable', sourceCount: 0 }));

    const { summary } = getUsageLogs(db, { days: 7 });
    assert.equal(summary.total, 11);
    assert.equal(summary.avgMs, Math.round((10 + 20 + 30 + 40 + 50 + 60 + 70 + 80 + 90 + 1000 + 5) / 11));
    assert.equal(summary.p95Ms, 1000);
    assert.equal(summary.errors, 1);
  });

  it('lists recent questions newest first, with the username or null for guests', async () => {
    const db = openDb(':memory:');
    const alice = await createUser(db, { username: 'alice', password: 'pass-12345-x' });
    logChatQuery(db, entry({ userId: alice.id, responseMs: 12.6 }));
    logChatQuery(db, entry({ userId: null, httpStatus: 504, retrievalStatus: null, sourceCount: 0 }));

    const { recent } = getUsageLogs(db);
    assert.equal(recent.length, 2);
    assert.deepEqual(
      recent.map((r) => [r.username, r.httpStatus, r.retrievalStatus]),
      [[null, 504, null], ['alice', 200, 'connected']],
    );
    assert.equal(recent[1].responseMs, 13); // rounded
    assert.equal(typeof recent[0].createdAt, 'number');
    assert.deepEqual(Object.keys(recent[0]).sort(), ['createdAt', 'httpStatus', 'id', 'responseMs', 'retrievalStatus', 'sourceCount', 'username']);
  });

  it('only counts the chosen window, and groups by day', () => {
    const db = openDb(':memory:');
    const now = Date.UTC(2026, 10, 16, 12);
    const at = (ms) => db.prepare(
      'INSERT INTO chat_logs (created_at, user_id, response_ms, http_status, retrieval_status, source_count, message_length) VALUES (?, NULL, 50, 200, NULL, 0, 5)',
    ).run(ms);
    const HOUR = 60 * 60 * 1000;
    at(now - 2 * HOUR); // today
    at(now - 2 * HOUR + 1000); // today
    at(now - 3 * DAY);
    at(now - 10 * DAY); // outside a 7-day window

    const week = getUsageLogs(db, { days: 7, now });
    assert.equal(week.summary.total, 3);
    assert.deepEqual(week.perDay, [{ day: '2026-11-13', count: 1 }, { day: '2026-11-16', count: 2 }]);
    assert.equal(getUsageLogs(db, { days: 30, now }).summary.total, 4);
    assert.equal(getUsageLogs(db, { days: 1, now }).summary.total, 2); // the last 24 hours
  });

  it('is all zeros with nothing logged', () => {
    const logs = getUsageLogs(openDb(':memory:'));
    assert.deepEqual(logs.summary, { total: 0, avgMs: 0, p95Ms: 0, errors: 0 });
    assert.deepEqual([logs.perDay, logs.recent], [[], []]);
  });

  it('never throws, so logging can never break a chat answer', (t) => {
    t.mock.method(console, 'error', () => {});
    assert.doesNotThrow(() => logChatQuery(undefined, entry()));
    const db = openDb(':memory:');
    db.exec('DROP TABLE chat_logs');
    assert.doesNotThrow(() => logChatQuery(db, entry()));
  });
});

describe('usage logs through the API', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('records every chat question, including ones that fail', async (ctx) => {
    ctx.mock.method(console, 'error', () => {}); // the crash below is on purpose
    const guest = t.client();
    await guest.post('/api/chat/send', { message: 'Is this a scam?' });
    const failing = await startTestServer({ chatReply: async () => { throw new Error('boom'); } });
    // a crash inside the reply still gets logged (as a 500) by the route's finally block
    await failing.client().post('/api/chat/send', { message: 'Hello' }).catch(() => {});
    const crashed = getUsageLogs(failing.db).recent;
    await failing.close();

    const [row] = getUsageLogs(t.db).recent;
    assert.equal(row.httpStatus, 200);
    assert.equal(row.username, null);
    assert.equal(row.retrievalStatus, 'not_configured');
    assert.equal(crashed.length, 1);
    assert.equal(crashed[0].httpStatus, 500);
  });

  it('does not log invalid requests', async () => {
    const before = getUsageLogs(t.db).summary.total;
    await t.client().post('/api/chat/send', { message: '   ' });
    assert.equal(getUsageLogs(t.db).summary.total, before);
  });

  it('shows the logs to Administrators only, with the window clamped to 1-90 days', async () => {
    assert.equal((await t.client().get('/api/dashboard/logs')).status, 401);
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'logs-dev');
    assert.equal((await dev.get('/api/dashboard/logs')).status, 403);

    const admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR, 'logs-admin');
    for (const [query, days] of [['', 7], ['?days=30', 30], ['?days=0', 7], ['?days=-5', 1], ['?days=500', 90], ['?days=abc', 7]]) {
      const res = await admin.get(`/api/dashboard/logs${query}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.days, days, query);
      assert.ok(res.body.summary.total >= 1);
    }
  });
});
