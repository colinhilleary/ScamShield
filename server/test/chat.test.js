// getChatReply(): what is sent to Gemini. A fake fetch captures the request, so nothing reaches the real API.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getChatReply } from '../src/services/chat.js';

function fakeGemini() {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'A reply.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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

// These pin the chat's error messages word for word, so the shared Gemini helper can't change what people see.
describe('getChatReply errors', () => {
  const respond = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const cases = [
    ['no API key', { apiKey: '  ' }, 503, 'The chatbot is not configured yet. Please try again later.'],
    ['an invalid key', { fetchImpl: respond(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }) }, 503,
      "The chatbot's AI credentials were rejected. Please contact the site administrator."],
    ['a forbidden key', { fetchImpl: respond(403, {}) }, 503, "The chatbot's AI credentials were rejected. Please contact the site administrator."],
    ['an unknown model', { fetchImpl: respond(404, {}) }, 503, "The chatbot's configured AI model is unavailable. Please contact the site administrator."],
    ['the rate limit', { fetchImpl: respond(429, {}) }, 503, 'The chatbot is busy or its usage limit was reached. Please try again later.'],
    ['a server error', { fetchImpl: respond(500, {}) }, 502, 'The chatbot could not reach its AI service. Please try again later.'],
    ['a blocked answer', { fetchImpl: respond(200, { candidates: [{ finishReason: 'SAFETY', content: { parts: [{ text: 'x' }] } }] }) }, 502,
      'The chatbot could not produce a complete answer. Please try rephrasing your question.'],
    ['an empty answer', { fetchImpl: respond(200, { candidates: [] }) }, 502,
      'The chatbot could not produce a complete answer. Please try rephrasing your question.'],
    ['a timeout', { fetchImpl: async () => { throw new DOMException('timed out', 'TimeoutError'); } }, 504,
      'The chatbot took too long to respond. Please try again.'],
    ['no connection', { fetchImpl: async () => { throw new TypeError('fetch failed'); } }, 502,
      'The chatbot is temporarily unavailable. Please try again later.'],
    ['a reply that is not JSON', { fetchImpl: async () => new Response('<html>', { status: 200 }) }, 502,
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
