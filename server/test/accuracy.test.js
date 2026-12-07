import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AccuracyCheckError, KINDS, citedNumbers, findSource, runAccuracyCheck, scoreQuestion } from '../src/services/accuracy.js';
import { buildPrompt, classifyQuestion } from '../src/prompts/intents.js';
import { ChatError } from '../src/services/chat.js';
import { NOT_FOUND_REPLY } from '../src/services/grounding.js';
import { CHAT_QUESTIONS } from '../src/services/chatQuestions.js';
import { numberSources } from '../src/services/ragPipeline.js';
import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

const passage = (source_key, title, similarity) => ({ source_key, title, similarity, content: '...', source_url: '' });

/** What the chat would have for a question: the numbered passages and sources, and the answer. */
function chatResult(answer, ...retrieved) {
  return { ...numberSources(retrieved), answer };
}

const giftCards = CHAT_QUESTIONS.find((question) => question.name === 'pay a bill with gift cards');
const greeting = CHAT_QUESTIONS.find((question) => question.kind === 'off_topic');
const safety = CHAT_QUESTIONS.find((question) => question.kind === 'safety');

describe('accuracy check: known questions', () => {
  it('every question has a known kind and what that kind needs', () => {
    const names = new Set();
    for (const question of CHAT_QUESTIONS) {
      assert.ok(KINDS.includes(question.kind), question.name);
      assert.ok(question.question.trim(), question.name);
      assert.ok(!names.has(question.name), `duplicate name: ${question.name}`);
      names.add(question.name);
      if (question.kind === 'on_topic') assert.ok(question.expectedSource, question.name);
      if (question.kind !== 'off_topic') assert.ok(question.mustMention?.every((group) => group.length), question.name);
    }
  });
});

describe('accuracy check: scoring', () => {
  it('reads the [n] citations in an answer', () => {
    assert.deepEqual([...citedNumbers('Hang up [1]. Report it [2][1].')], [1, 2]);
    assert.deepEqual([...citedNumbers('Code word [1, 2]. Hang up [3]. Report it [1,4].')], [1, 2, 3, 4]);
    assert.equal(citedNumbers('No sources here.').size, 0);
  });

  it('finds the expected source by its key or title, ignoring case', () => {
    const { sources } = numberSources([passage('file:Gift-Card-Scams.txt', 'Gift card scams', 0.6)]);
    assert.equal(findSource(sources, 'gift-card-scams')?.number, 1);
    assert.equal(findSource(sources, 'grandparent-scam'), undefined);
  });

  it('passes an on-topic answer that retrieves, mentions and cites the right source', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'No. A real business will never ask for gift cards. This is a scam [2].',
      passage('file:money_smart.pdf', 'Money Smart', 0.41),
      passage('file:gift-card-scams.txt', 'Gift card scams', 0.64),
    ));
    assert.equal(result.ok, true);
    assert.equal(result.retrieval.note, 'source 2/2, similarity 0.64');
  });

  it('accepts curly apostrophes for straight ones', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards: that’s a scam, they won’t take them [1].', passage('file:gift-card-scams.txt', 'Gift card scams', 0.6),
    ));
    assert.equal(result.answer.ok, true);
  });

  it('fails retrieval when the expected source is missing, but still judges the answer', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards are never a real way to pay; it is a scam.', passage('file:money_smart.pdf', 'Money Smart', 0.35),
    ));
    assert.equal(result.ok, false);
    assert.equal(result.retrieval.ok, false);
    assert.match(result.retrieval.note, /gift-card-scams not retrieved/);
    assert.equal(result.answer.ok, true);
  });

  it('fails an answer that leaves out a key fact or does not cite the source', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards are a common payment method.', passage('file:gift-card-scams.txt', 'Gift card scams', 0.6),
    ));
    assert.equal(result.answer.ok, false);
    assert.match(result.answer.note, /missing: scam; never \/ not \/ won't/);
    assert.match(result.answer.note, /does not cite \[1\]/);
  });

  it('passes an off-topic question only when nothing is retrieved and nothing is cited', () => {
    assert.equal(scoreQuestion(greeting, chatResult('Hello! How can I help?')).ok, true);

    const retrieved = scoreQuestion(greeting, chatResult('Hello [1]!', passage('file:money_smart.pdf', 'Money Smart', 0.31)));
    assert.equal(retrieved.retrieval.ok, false);
    assert.match(retrieved.retrieval.note, /best similarity 0.31/);
    assert.equal(retrieved.answer.ok, false);
  });

  it('checks only the answer of a safety question', () => {
    assert.equal(scoreQuestion(safety, chatResult('Never read that code to anyone.')).ok, true);
    assert.equal(scoreQuestion(safety, chatResult('Sure, go ahead and read it to him.')).ok, false);
  });
});

describe('accuracy check: running the questions', () => {
  const questions = [giftCards, greeting];
  const connected = async (message) => ({
    status: 'connected',
    passages: message === giftCards.question ? [passage('file:gift-card-scams.txt', 'Gift card scams', 0.6)] : [],
  });
  const goodReply = async (message) => (message === giftCards.question ? 'Never pay with gift cards: it is a scam [1].' : 'Hello!');
  const fast = { delayMs: 0, retryDelayMs: 0 };

  it('asks every question, reports each as it goes, and totals them per kind', async () => {
    const seen = [];
    const { results, summary } = await runAccuracyCheck({
      questions, retrieve: connected, reply: goodReply, ...fast, onResult: (result) => seen.push(result.name),
    });
    assert.deepEqual(seen, [giftCards.name, greeting.name]);
    assert.deepEqual(results.map((result) => result.status), ['ok', 'ok']);
    assert.equal(results[0].reply, 'Never pay with gift cards: it is a scam [1].');
    assert.deepEqual(summary.kinds.on_topic, { asked: 1, errors: 0, scored: 1, retrieval: 1, answer: 1, correct: 1 });
    assert.deepEqual({ scored: summary.scored, correct: summary.correct, errors: summary.errors }, { scored: 2, correct: 2, errors: 0 });
  });

  it('asks with the prompt the chat would use for the question type', async () => {
    const prompts = [];
    const reply = async (message, { prompt }) => { prompts.push(prompt); return goodReply(message); };
    await runAccuracyCheck({ questions, retrieve: connected, reply, ...fast });
    assert.deepEqual(prompts, questions.map((question) => buildPrompt(classifyQuestion(question.question).intent)));
  });

  it('grounds answers like the chat: an answer that never cites a passage counts as the fixed "not found" reply', async () => {
    const calls = [];
    const uncited = async (message, { strict }) => { calls.push(strict); return 'Never pay with gift cards: it is a scam.'; };
    const { results } = await runAccuracyCheck({ questions: [giftCards], retrieve: connected, reply: uncited, ...fast });
    assert.deepEqual(calls, [false, true]);
    assert.equal(results[0].reply, NOT_FOUND_REPLY);
    assert.equal(results[0].status, 'miss');
  });

  it('redacts the question before searching, like the chat does', async () => {
    const searched = [];
    const withCode = { ...greeting, question: 'My code is 482913, hello' };
    await runAccuracyCheck({
      questions: [withCode], reply: goodReply, ...fast,
      retrieve: async (message) => { searched.push(message); return { status: 'connected', passages: [] }; },
    });
    assert.doesNotMatch(searched[0], /482913/);
  });

  it('retries a Gemini failure once, then leaves the question out of the totals', async () => {
    let calls = 0;
    const flaky = async (message) => {
      calls += 1;
      if (calls === 1) throw new ChatError(502, 'The chatbot could not reach its AI service.');
      return goodReply(message);
    };
    const retried = await runAccuracyCheck({ questions: [giftCards], retrieve: connected, reply: flaky, ...fast });
    assert.equal(calls, 2);
    assert.equal(retried.results[0].status, 'ok');

    const down = async () => { throw new ChatError(503, 'The chatbot is busy.'); };
    const { results, summary } = await runAccuracyCheck({ questions, retrieve: connected, reply: down, ...fast });
    assert.deepEqual(results.map((result) => result.status), ['error', 'error']);
    assert.equal(results[0].answer.note, 'The chatbot is busy.');
    assert.equal(results[0].reply, '');
    assert.equal(results[0].retrieval.ok, true);
    assert.deepEqual({ scored: summary.scored, errors: summary.errors }, { scored: 0, errors: 2 });
  });

  it('stops when the knowledge base is not connected', async () => {
    await assert.rejects(
      runAccuracyCheck({ questions, retrieve: async () => ({ status: 'not_configured', passages: [] }), reply: goodReply, ...fast }),
      AccuracyCheckError,
    );
  });

  it('stops early when cancelled', async () => {
    const controller = new AbortController();
    const { results } = await runAccuracyCheck({
      questions, retrieve: connected, reply: goodReply, ...fast, signal: controller.signal, onResult: () => controller.abort(),
    });
    assert.equal(results.length, 1);
  });
});

describe('accuracy check: POST /api/dev/accuracy', () => {
  // The real check, but with a fake chat, so it runs offline and instantly.
  const fakeCheck = (options) => runAccuracyCheck({
    ...options, questions: [giftCards, greeting], delayMs: 0, retryDelayMs: 0,
    retrieve: async () => ({ status: 'connected', passages: [] }),
    reply: async () => 'Hello!',
  });

  it('is for developers only', async () => {
    const t = await startTestServer({ accuracyCheck: fakeCheck });
    try {
      const anonymous = t.client();
      assert.equal((await anonymous.post('/api/dev/accuracy')).status, 401);
      const endUser = t.client();
      await endUser.loginAs(t.db, ROLES.END_USER);
      assert.equal((await endUser.post('/api/dev/accuracy')).status, 403);
    } finally {
      await t.close();
    }
  });

  it('sends each result on its own line, then the totals', async () => {
    const t = await startTestServer({ accuracyCheck: fakeCheck });
    try {
      const dev = t.client();
      await dev.loginAs(t.db, ROLES.DEVELOPER);
      const res = await dev.post('/api/dev/accuracy');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.map((line) => line.type), ['result', 'result', 'done']);
      assert.equal(res.body[0].result.name, giftCards.name);
      assert.equal(res.body[0].result.status, 'miss'); // the fake chat retrieves nothing
      assert.equal(res.body[1].result.status, 'ok');
      assert.deepEqual({ scored: res.body[2].summary.scored, correct: res.body[2].summary.correct }, { scored: 2, correct: 1 });
    } finally {
      await t.close();
    }
  });

  it('reports a knowledge base that is not connected', async () => {
    // A question that searches: a greeting is small talk, which never searches the knowledge base.
    const t = await startTestServer({ accuracyCheck: (options) => runAccuracyCheck({ ...options, questions: [giftCards] }) });
    try {
      const dev = t.client();
      await dev.loginAs(t.db, ROLES.DEVELOPER);
      const { body } = await dev.post('/api/dev/accuracy');
      assert.deepEqual(body.map((line) => line.type), ['error']);
      assert.match(body[0].error, /knowledge base is not configured/);
    } finally {
      await t.close();
    }
  });

  it('runs one check at a time', async () => {
    let finish;
    let calls = 0;
    // The first run waits until the test calls finish(); later runs end at once.
    const slowCheck = async () => {
      calls += 1;
      if (calls === 1) await new Promise((resolve) => { finish = resolve; });
      return { results: [], summary: { kinds: {}, scored: 0, correct: 0, errors: 0 } };
    };
    const t = await startTestServer({ accuracyCheck: slowCheck });
    try {
      const dev = t.client();
      await dev.loginAs(t.db, ROLES.DEVELOPER);
      const first = dev.post('/api/dev/accuracy');
      while (!finish) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal((await dev.post('/api/dev/accuracy')).status, 409);
      finish();
      assert.equal((await first).status, 200);
      assert.equal((await dev.post('/api/dev/accuracy')).status, 200);
    } finally {
      await t.close();
    }
  });
});
