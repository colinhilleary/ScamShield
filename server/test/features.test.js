import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createDemoUsers } from '../src/demoUsers.js';
import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

describe('chat', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('replies', async () => {
    const res = await t.client().post('/api/chat/send', { message: 'Is this a scam?' });
    assert.equal(res.status, 200);
    assert.ok(res.body.reply);
  });

  it('rejects empty and oversized messages', async () => {
    const c = t.client();
    assert.equal((await c.post('/api/chat/send', { message: '   ' })).status, 400);
    assert.equal((await c.post('/api/chat/send', { message: 'x'.repeat(2001) })).status, 400);
  });
});

describe('scanner', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('flags scammy text', async () => {
    const res = await t.client().post('/api/scan', {
      text: 'URGENT: pay with a gift card or your account is suspended. Verify your account now.',
    });
    assert.equal(res.body.level, 'high');
    assert.ok(res.body.reasons.some((r) => r.includes('gift card')));
  });

  it('finds no warning signs in ordinary text', async () => {
    const res = await t.client().post('/api/scan', { text: 'See you at lunch on Tuesday.' });
    assert.equal(res.body.level, 'low');
    assert.deepEqual(res.body.reasons, []);
  });

  it('requires some text', async () => {
    assert.equal((await t.client().post('/api/scan', { text: '' })).status, 400);
  });
});

describe('quiz', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  const answersFor = (rows, correct) =>
    Object.fromEntries(rows.map((r) => [r.id, r.is_scam === 1 === correct ? 'scam' : 'legit']));

  it('has seeded questions and does not reveal the answers', async () => {
    const { body } = await t.client().get('/api/quiz/questions');
    assert.ok(body.questions.length > 0);
    for (const q of body.questions) assert.deepEqual(Object.keys(q).sort(), ['id', 'scenario']);
  });

  it('scores right and wrong answers', async () => {
    const rows = t.db.prepare('SELECT id, is_scam FROM quiz_questions').all();
    const c = t.client();
    const right = await c.post('/api/quiz/submit', { answers: answersFor(rows, true) });
    assert.equal(right.body.score, rows.length);
    const wrong = await c.post('/api/quiz/submit', { answers: answersFor(rows, false) });
    assert.equal(wrong.body.score, 0);
  });

  it('counts skipped questions as unanswered', async () => {
    const res = await t.client().post('/api/quiz/submit', { answers: {} });
    assert.equal(res.body.score, 0);
    assert.ok(res.body.results.every((r) => !r.answered && r.explanation));
  });
});

describe('demo users', () => {
  it('creates one user per role, and is safe to run twice', async () => {
    const t = await startTestServer();
    await createDemoUsers(t.db);
    await createDemoUsers(t.db);
    const roles = t.db.prepare('SELECT role FROM users').all().map((r) => r.role).sort();
    assert.deepEqual(roles, [ROLES.ADMINISTRATOR, ROLES.DEVELOPER, ROLES.END_USER].sort());
    await t.close();
  });

  it('refuses to run in production', async () => {
    const t = await startTestServer();
    await assert.rejects(createDemoUsers(t.db, { production: true }));
    await t.close();
  });
});
