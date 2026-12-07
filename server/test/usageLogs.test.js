// Usage logs (Administrator story 12): recording chat questions and the dashboard summary.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';

import { openDb } from '../src/db.js';
import { ROLES } from '../src/roles.js';
import { ChatError } from '../src/services/chat.js';
import { createUser } from '../src/users.js';
import { getUsageLogs, logChatQuery, summarizeQuestion } from '../src/usageLogs.js';
import { startTestServer } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const entry = (overrides = {}) => ({ userId: null, responseMs: 100, httpStatus: 200, question: 'Is this a scam?', ...overrides });

describe('summarizeQuestion', () => {
  it('keeps short questions as they are, on one line', () => {
    assert.equal(summarizeQuestion('  Is this\n a scam?  '), 'Is this a scam?');
  });

  it('keeps only the first sentence, cut at a word to 80 characters', () => {
    assert.equal(summarizeQuestion('Someone called about my bank. They said I owe money. What now?'), 'Someone called about my bank.');
    const long = 'Someone who said they were from my bank called me this morning and asked me to move all of my savings';
    const summary = summarizeQuestion(long);
    assert.ok(summary.length <= 81, summary);
    assert.ok(summary.endsWith('…'));
    assert.ok(long.startsWith(summary.slice(0, -1)));
  });

  it('removes card numbers, ID numbers, codes, email addresses and phone numbers', () => {
    const summary = summarizeQuestion('Card 4111 1111 1111 1111 and SSN 123-45-6789, email me at jo@example.com or call 555-123-4567');
    assert.doesNotMatch(summary, /4111|6789|jo@example|555-123/);
  });

  it('never cuts a [… removed] marker in half', () => {
    const ask = (words) => summarizeQuestion(`Someone emailed me from help@paypa1-support.com asking ${words} 555-123-4567 and read them a code.`);
    assert.equal(ask('me to call'), 'Someone emailed me from [email removed] asking me to call [phone number removed]…');
    assert.equal(ask('that I call'), 'Someone emailed me from [email removed] asking that I call…');
  });
});

describe('logChatQuery and getUsageLogs', () => {
  it('summarises totals, average response time and failures', () => {
    const db = openDb(':memory:');
    for (const ms of [10, 20, 30]) logChatQuery(db, entry({ responseMs: ms }));
    logChatQuery(db, entry({ responseMs: 40, httpStatus: 503 }));
    logChatQuery(db, entry({ responseMs: 50, httpStatus: 500 }));

    const { summary } = getUsageLogs(db, { days: 7 });
    assert.deepEqual(summary, { total: 5, avgMs: 30, failures: 2 });
  });

  it('lists recent questions newest first, by user ID, with a short summary and the result', async () => {
    const db = openDb(':memory:');
    const alice = await createUser(db, { username: 'alice', password: 'pass-12345-x' });
    logChatQuery(db, entry({ userId: alice.id, responseMs: 12.6, question: 'My card is 4111 1111 1111 1111. Is that safe?' }));
    logChatQuery(db, entry({ userId: null, httpStatus: 504, question: 'Hello' }));

    const { recent } = getUsageLogs(db);
    assert.deepEqual(recent.map((r) => [r.userId, r.httpStatus, r.question]), [
      [null, 504, 'Hello'],
      [alice.id, 200, 'My card is [card number removed].'],
    ]);
    assert.equal(recent[1].responseMs, 13); // rounded
    assert.equal(typeof recent[0].createdAt, 'number');
    assert.deepEqual(Object.keys(recent[0]).sort(), ['createdAt', 'httpStatus', 'id', 'intent', 'intentLabel', 'question', 'responseMs', 'userId']);
  });

  it('records the question type and counts questions by type', () => {
    const db = openDb(':memory:');
    logChatQuery(db, entry({ intent: 'scam_check' }));
    logChatQuery(db, entry({ intent: 'scam_check' }));
    logChatQuery(db, entry({ intent: 'recovery' }));
    logChatQuery(db, entry()); // a row without a type, like ones logged before types were recorded

    const { recent, perIntent } = getUsageLogs(db);
    assert.deepEqual(recent.map((r) => r.intent), [null, 'recovery', 'scam_check', 'scam_check']);
    assert.deepEqual(perIntent, [
      { intent: 'scam_check', intentLabel: 'Scam check', count: 2 },
      { intent: null, intentLabel: null, count: 1 },
      { intent: 'recovery', intentLabel: 'Recovery help', count: 1 },
    ]);
  });

  it('only counts the chosen window, and groups by day', () => {
    const db = openDb(':memory:');
    const now = Date.UTC(2026, 10, 16, 12);
    const at = (ms) => db.prepare('INSERT INTO chat_logs (created_at, user_id, response_ms, http_status, question) VALUES (?, NULL, 50, 200, ?)').run(ms, 'Hi');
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
    assert.deepEqual(logs.summary, { total: 0, avgMs: 0, failures: 0 });
    assert.deepEqual([logs.perDay, logs.recent], [[], []]);
  });

  it('upgrades an older chat_logs table, keeping its rows', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'scamshield-')), 'old.sqlite');
    const old = new DatabaseSync(file);
    old.exec('CREATE TABLE chat_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, user_id INTEGER, response_ms INTEGER NOT NULL)');
    old.prepare('INSERT INTO chat_logs (created_at, user_id, response_ms) VALUES (?, 3, 40)').run(Date.now());
    old.close();

    const db = openDb(file);
    logChatQuery(db, entry({ httpStatus: 502, question: 'Is this real?' }));
    const { summary, recent } = getUsageLogs(db);
    db.close();
    assert.deepEqual(summary, { total: 2, avgMs: 70, failures: 1 });
    // A row from before the upgrade has no recorded result or question.
    assert.deepEqual(recent.map((r) => [r.httpStatus, r.question]), [[502, 'Is this real?'], [null, null]]);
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

  it('records every chat question with its result, including ones that fail', async (ctx) => {
    ctx.mock.method(console, 'error', () => {}); // the crash below is on purpose
    await t.client().post('/api/chat/send', { message: 'Is this a scam? My code is 482913.' });
    const [row] = getUsageLogs(t.db).recent;
    assert.deepEqual([row.httpStatus, row.userId, row.question], [200, null, 'Is this a scam?']);

    const busy = await startTestServer({ chatReply: async () => { throw new ChatError(503, 'Busy.'); } });
    await busy.client().post('/api/chat/send', { message: 'Hello' });
    const [failed] = getUsageLogs(busy.db).recent;
    await busy.close();
    assert.equal(failed.httpStatus, 503);

    const failing = await startTestServer({ chatReply: async () => { throw new Error('boom'); } });
    // a crash inside the reply still gets logged (as a 500) by the route's finally block
    await failing.client().post('/api/chat/send', { message: 'Hello' }).catch(() => {});
    const crashed = getUsageLogs(failing.db);
    await failing.close();
    assert.equal(crashed.recent[0].httpStatus, 500);
    assert.equal(crashed.summary.failures, 1);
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
