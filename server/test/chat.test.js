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
