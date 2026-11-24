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

  it('answers with general guidance when the knowledge base is not configured', async () => {
    const res = await t.client().post('/api/chat/send', { message: 'Hello!' });
    assert.deepEqual(res.body.sources, []);
    assert.equal(res.body.answerType, 'general');
    assert.equal(res.body.retrievalStatus, 'not_configured');
  });
});

describe('chat with knowledge-base passages', () => {
  const passage = (source_key, title, content, extra = {}) => ({ source_key, title, source_url: '', content, ...extra });
  let t;
  let replyPassages;
  before(async () => {
    t = await startTestServer({
      chatRetrieve: async () => ({
        status: 'connected',
        passages: [
          passage('file:money_smart.pdf', 'Money Smart', 'Never pay with gift cards.', { page: 12 }),
          passage('url:https://example.org/deepfakes', 'Deepfakes guide', 'Voices can be faked.',
            { source_url: 'https://example.org/deepfakes' }),
          passage('file:money_smart.pdf', 'Money Smart', 'Hang up and call back.', { page: 14 }),
        ],
      }),
      chatReply: async (_message, { passages }) => {
        replyPassages = passages;
        return 'Answer citing [1] and [2].';
      },
    });
  });
  after(() => t.close());

  it('numbers one source per knowledge-base source and gives the passages to the reply', async () => {
    const res = await t.client().post('/api/chat/send', { message: 'Is a gift card payment ever safe?' });
    assert.equal(res.status, 200);
    assert.equal(res.body.answerType, 'with_sources');
    assert.equal(res.body.retrievalStatus, 'connected');
    assert.deepEqual(res.body.sources, [
      { id: 'file:money_smart.pdf', number: 1, title: 'Money Smart', source_url: '' },
      { id: 'url:https://example.org/deepfakes', number: 2, title: 'Deepfakes guide', source_url: 'https://example.org/deepfakes' },
    ]);
    assert.deepEqual(replyPassages.map((p) => [p.source_number, p.content]), [
      [1, 'Never pay with gift cards.'],
      [2, 'Voices can be faked.'],
      [1, 'Hang up and call back.'],
    ]);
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

describe('chat keeps the conversation context', () => {
  let t;
  let replyHistory;
  let searchedFor;
  before(async () => {
    t = await startTestServer({
      chatRetrieve: async (query) => {
        searchedFor = query;
        return { status: 'connected', passages: [] };
      },
      chatReply: async (_message, { history }) => {
        replyHistory = history;
        return 'Follow-up answer.';
      },
    });
  });
  after(() => t.close());

  it('passes earlier turns to the reply and searches with the previous question', async () => {
    const history = [
      { role: 'user', text: 'Someone called saying they are from the IRS.' },
      { role: 'model', text: 'That is very likely a scam.' },
    ];
    const res = await t.client().post('/api/chat/send', { message: 'What should I do now?', history });
    assert.equal(res.status, 200);
    assert.deepEqual(replyHistory, history);
    assert.equal(searchedFor, 'Someone called saying they are from the IRS.\nWhat should I do now?');
  });

  it('searches with the message alone when there is no history', async () => {
    await t.client().post('/api/chat/send', { message: 'Hello' });
    assert.equal(searchedFor, 'Hello');
    assert.deepEqual(replyHistory, []);
  });

  it('keeps only the most recent turns and cuts long ones', async () => {
    const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: `turn ${i}` }));
    history[29].text = 'x'.repeat(5000);
    await t.client().post('/api/chat/send', { message: 'Next', history });
    assert.equal(replyHistory.length, 20);
    assert.equal(replyHistory[0].text, 'turn 10');
    assert.equal(replyHistory[19].text.length, 4000);
  });

  it('rejects malformed history', async () => {
    const c = t.client();
    for (const history of ['nope', [{ role: 'system', text: 'hi' }], [{ role: 'user' }], [null]]) {
      assert.equal((await c.post('/api/chat/send', { message: 'Hi', history })).status, 400);
    }
  });
});
