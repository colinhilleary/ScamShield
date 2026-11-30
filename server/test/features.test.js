import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createDemoUsers } from '../src/demoUsers.js';
import { ROLES } from '../src/roles.js';
import { NOT_FOUND_REPLY, NOT_IN_DATASET, UNAVAILABLE_REPLY } from '../src/services/grounding.js';
import { startTestServer } from './helpers.js';

describe('chat', () => {
  let t;
  let replyCalls;
  before(async () => (t = await startTestServer({
    chatReply: async (message, options) => {
      replyCalls.push({ message, ...options });
      return `Test reply to: ${message}`;
    },
  })));
  beforeEach(() => (replyCalls = []));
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

  it('gives the fixed reply, without generating anything, when the knowledge base is not configured', async () => {
    const res = await t.client().post('/api/chat/send', { message: 'Is a gift card payment ever safe?' });
    assert.equal(res.body.reply, UNAVAILABLE_REPLY);
    assert.deepEqual(res.body.sources, []);
    assert.equal(res.body.answerType, 'not_found');
    assert.equal(res.body.retrievalStatus, 'not_configured');
    assert.deepEqual(replyCalls, []);
  });

  it('answers small talk conversationally, without searching the dataset', async () => {
    const res = await t.client().post('/api/chat/send', { message: 'Hello!' });
    assert.equal(res.body.reply, 'Test reply to: Hello!');
    assert.equal(res.body.answerType, 'conversation');
    assert.equal(res.body.retrievalStatus, 'skipped');
    assert.equal(replyCalls[0].mode, 'conversation');
  });
});

describe('chat answers only from knowledge-base passages', () => {
  const passage = (source_key, title, content, extra = {}) => ({ source_key, title, source_url: '', content, ...extra });
  const PASSAGES = [
    passage('file:money_smart.pdf', 'Money Smart', 'Never pay with gift cards.', { page: 14 }),
    passage('url:https://example.org/deepfakes', 'Deepfakes guide', 'Voices can be faked.',
      { source_url: 'https://example.org/deepfakes' }),
    passage('file:money_smart.pdf', 'Money Smart', 'Hang up and call back.', { page: 12 }),
  ];
  let t;
  let replies; // what the stubbed model says, one per call
  let replyCalls;
  let retrieved;
  before(async () => {
    t = await startTestServer({
      chatRetrieve: async () => retrieved,
      chatReply: async (_message, options) => {
        replyCalls.push(options);
        return replies.shift();
      },
    });
  });
  beforeEach(() => {
    replyCalls = [];
    retrieved = { status: 'connected', passages: PASSAGES };
  });
  after(() => t.close());
  const ask = (message = 'Is a gift card payment ever safe?') => t.client().post('/api/chat/send', { message });

  it('numbers one source per knowledge-base source and lists the cited ones with pages and an excerpt', async () => {
    replies = ['Never pay with gift cards [1]. Voices can be faked [2].'];
    const res = await ask();
    assert.equal(res.status, 200);
    assert.equal(res.body.answerType, 'grounded');
    assert.equal(res.body.retrievalStatus, 'connected');
    assert.deepEqual(res.body.sources, [
      { id: 'file:money_smart.pdf', number: 1, title: 'Money Smart', source_url: '', pages: [12, 14],
        excerpt: 'Never pay with gift cards.' },
      { id: 'url:https://example.org/deepfakes', number: 2, title: 'Deepfakes guide',
        source_url: 'https://example.org/deepfakes', pages: [], excerpt: 'Voices can be faked.' },
    ]);
    assert.deepEqual(replyCalls[0].passages.map((p) => [p.source_number, p.content]), [
      [1, 'Never pay with gift cards.'],
      [2, 'Voices can be faked.'],
      [1, 'Hang up and call back.'],
    ]);
    assert.equal(replyCalls[0].strict, false);
  });

  it('lists only the sources the answer cites', async () => {
    replies = ['Never pay with gift cards [1].'];
    const res = await ask();
    assert.deepEqual(res.body.sources.map((s) => s.number), [1]);
  });

  it('removes citations to sources that do not exist', async () => {
    replies = ['Never pay with gift cards [1]. Call this number [7].'];
    const res = await ask();
    assert.equal(res.body.reply, 'Never pay with gift cards [1]. Call this number.');
    assert.deepEqual(res.body.sources.map((s) => s.number), [1]);
  });

  it('retries once when the answer cites nothing, then gives the fixed reply', async () => {
    replies = ['Gift cards are always a scam.', 'Still no citations.'];
    const res = await ask();
    assert.deepEqual(replyCalls.map((call) => call.strict), [false, true]);
    assert.equal(res.body.reply, NOT_FOUND_REPLY);
    assert.equal(res.body.answerType, 'not_found');
    assert.deepEqual(res.body.sources, []);
  });

  it('accepts a cited answer on the retry', async () => {
    replies = ['Gift cards are always a scam.', 'Never pay with gift cards [1].'];
    const res = await ask();
    assert.equal(res.body.answerType, 'grounded');
    assert.equal(res.body.reply, 'Never pay with gift cards [1].');
  });

  it('gives the fixed reply when the model says the passages do not answer the question', async () => {
    replies = [NOT_IN_DATASET];
    const res = await ask();
    assert.equal(res.body.reply, NOT_FOUND_REPLY);
    assert.equal(res.body.answerType, 'not_found');
    assert.equal(replyCalls.length, 1);
  });

  it('gives the fixed reply, without generating anything, when no passage matches', async () => {
    retrieved = { status: 'connected', passages: [] };
    const res = await ask('What is the capital of France?');
    assert.equal(res.body.reply, NOT_FOUND_REPLY);
    assert.equal(res.body.answerType, 'not_found');
    assert.deepEqual(replyCalls, []);
  });

  it('says the reference material is unavailable when the search failed', async () => {
    retrieved = { status: 'unavailable', passages: [] };
    const res = await ask();
    assert.equal(res.body.reply, UNAVAILABLE_REPLY);
    assert.equal(res.body.retrievalStatus, 'unavailable');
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
        return { status: 'connected', passages: [{ source_key: 'file:irs.pdf', title: 'IRS scams', source_url: '',
          content: 'The IRS does not call demanding payment.' }] };
      },
      chatReply: async (_message, { history }) => {
        replyHistory = history;
        return 'Follow-up answer [1].';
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
    await t.client().post('/api/chat/send', { message: 'Is the IRS calling me?' });
    assert.equal(searchedFor, 'Is the IRS calling me?');
    assert.deepEqual(replyHistory, []);
  });

  it('keeps only the most recent turns and cuts long ones', async () => {
    const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: `turn ${i}` }));
    history[29].text = 'x'.repeat(5000);
    await t.client().post('/api/chat/send', { message: 'What next?', history });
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
