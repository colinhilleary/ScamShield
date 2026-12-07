// getChatReply(): what is sent to Gemini. A fake fetch captures the request, so nothing reaches the real API.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildPrompt, STRICT_REMINDER } from '../src/prompts/intents.js';
import { getChatReply } from '../src/services/chat.js';
import { geminiAnswer, geminiReply } from './helpers.js';

function fakeGemini() {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return geminiAnswer('A reply.')();
  };
  return { requests, fetchImpl };
}

const textsOf = (content) => content.parts.map((part) => part.text);

describe('getChatReply conversation history', () => {
  it('sends only the question and passages when there is no history', async () => {
    const gemini = fakeGemini();
    await getChatReply('Is this a scam?', { apiKey: 'test-key', fetchImpl: gemini.fetchImpl });
    const { contents } = gemini.requests[0].body;
    assert.equal(contents.length, 1);
    assert.equal(contents[0].role, 'user');
    assert.equal(textsOf(contents[0])[0], 'Is this a scam?');
  });

  it('sends earlier turns before the question, as user and model turns', async () => {
    const gemini = fakeGemini();
    await getChatReply('What should I do next?', {
      apiKey: 'test-key',
      fetchImpl: gemini.fetchImpl,
      history: [
        { role: 'user', text: 'Someone called saying they are the IRS.' },
        { role: 'assistant', text: 'That is very likely a scam.' },
      ],
    });
    const { contents } = gemini.requests[0].body;
    assert.deepEqual(contents.map((content) => content.role), ['user', 'model', 'user']);
    assert.deepEqual(textsOf(contents[0]), ['Someone called saying they are the IRS.']);
    assert.deepEqual(textsOf(contents[1]), ['That is very likely a scam.']);
    assert.equal(textsOf(contents[2])[0], 'What should I do next?');
    assert.match(textsOf(contents[2])[1], /^Retrieved reference passages/);
  });

  it('keeps turns alternating: drops a leading model turn and merges back-to-back user turns', async () => {
    const gemini = fakeGemini();
    await getChatReply('Third question', {
      apiKey: 'test-key',
      fetchImpl: gemini.fetchImpl,
      history: [
        { role: 'assistant', text: 'Hello! How can I help?' },
        { role: 'user', text: 'First question' },
        { role: 'user', text: 'Second question (the first reply failed)' },
      ],
    });
    const { contents } = gemini.requests[0].body;
    assert.deepEqual(contents.map((content) => content.role), ['user']);
    assert.deepEqual(textsOf(contents[0]).slice(0, 3), ['First question', 'Second question (the first reply failed)', 'Third question']);
  });
});

describe('getChatReply grounding', () => {
  it('adds the reminder to cite the passages on the retry', async () => {
    const gemini = fakeGemini();
    await getChatReply('Is this a scam?', { apiKey: 'test-key', fetchImpl: gemini.fetchImpl, strict: true });
    assert.equal(textsOf(gemini.requests[0].body.contents[0]).at(-1), STRICT_REMINDER);
  });

  it('sends no passages for a type that does not search, such as a creative request', async () => {
    const gemini = fakeGemini();
    await getChatReply('Write a practice script', { apiKey: 'test-key', fetchImpl: gemini.fetchImpl, prompt: buildPrompt('creative') });
    assert.deepEqual(textsOf(gemini.requests[0].body.contents[0]), ['Write a practice script']);
  });
});

// These pin the chat's error messages word for word, so the shared Gemini helper can't change what people see.
describe('getChatReply errors', () => {
  const cases = [
    ['no API key', { apiKey: '  ' }, 503, 'The chatbot is not configured yet. Please try again later.'],
    ['an invalid key', { fetchImpl: geminiReply(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }) }, 503,
      "The chatbot's AI credentials were rejected. Please contact the site administrator."],
    ['a forbidden key', { fetchImpl: geminiReply(403, {}) }, 503, "The chatbot's AI credentials were rejected. Please contact the site administrator."],
    ['an unknown model', { fetchImpl: geminiReply(404, {}) }, 503, "The chatbot's configured AI model is unavailable. Please contact the site administrator."],
    ['the rate limit', { fetchImpl: geminiReply(429, {}) }, 503, 'The chatbot is busy or its usage limit was reached. Please try again later.'],
    ['a server error', { fetchImpl: geminiReply(500, {}) }, 502, 'The chatbot could not reach its AI service. Please try again later.'],
    ['a blocked answer', { fetchImpl: geminiAnswer('x', 'SAFETY') }, 502,
      'The chatbot could not produce a complete answer. Please try rephrasing your question.'],
    ['an empty answer', { fetchImpl: geminiReply(200, { candidates: [] }) }, 502,
      'The chatbot could not produce a complete answer. Please try rephrasing your question.'],
    ['a timeout', { fetchImpl: async () => { throw new DOMException('timed out', 'TimeoutError'); } }, 504,
      'The chatbot took too long to respond. Please try again.'],
    ['no connection', { fetchImpl: async () => { throw new TypeError('fetch failed'); } }, 502,
      'The chatbot is temporarily unavailable. Please try again later.'],
    ['a reply that is not JSON', { fetchImpl: geminiReply(200, '<html>') }, 502,
      'The chatbot is temporarily unavailable. Please try again later.'],
  ];
  for (const [name, options, status, message] of cases) {
    it(`explains ${name}`, async () => {
      await assert.rejects(getChatReply('Hi', { apiKey: 'test-key', ...options }), (error) => {
        assert.equal(error.status, status);
        assert.equal(error.message, message);
        return true;
      });
    });
  }
});
