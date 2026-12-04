import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { GeminiError, generateJson, generateText } from '../src/services/gemini.js';

const respond = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const answer = (text, finishReason = 'STOP') => respond(200, { candidates: [{ finishReason, content: { parts: [{ text }] } }] });
const request = { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] };

async function reasonFor(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof GeminiError, `expected a GeminiError, got ${error}`);
    return error.reason;
  }
  assert.fail('expected it to throw');
}

describe('Gemini helper', () => {
  it('returns the text of a finished answer, skipping thought parts', async () => {
    const fetchImpl = respond(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking', thought: true }, { text: ' Hello. ' }] } }] });
    assert.equal(await generateText(request, { apiKey: 'k', fetchImpl }), 'Hello.');
  });

  it('sends the key in a header, never in the address, and to the chosen model', async () => {
    let sent;
    await generateText(request, { apiKey: ' k ', model: 'some-model', fetchImpl: async (url, init) => { sent = { url, init }; return answer('ok')(); } });
    assert.match(sent.url, /\/models\/some-model:generateContent$/);
    assert.equal(sent.init.headers['x-goog-api-key'], 'k');
    assert.doesNotMatch(sent.url, /key=/);
    assert.deepEqual(JSON.parse(sent.init.body), request);
  });

  it('asks for JSON in the given shape and parses it', async () => {
    let body;
    const schema = { type: 'OBJECT', properties: { question: { type: 'STRING' } } };
    const result = await generateJson({ ...request, generationConfig: { temperature: 0.7 } }, {
      schema, apiKey: 'k', fetchImpl: async (_url, init) => { body = JSON.parse(init.body); return answer('{"question":"Is this a scam?"}')(); },
    });
    assert.deepEqual(result, { question: 'Is this a scam?' });
    assert.deepEqual(body.generationConfig, { temperature: 0.7, responseMimeType: 'application/json', responseSchema: schema });
  });

  it('names what went wrong, so each caller can explain it in its own words', async () => {
    const cases = [
      ['not_configured', generateText(request, { apiKey: '  ' })],
      ['bad_key', generateText(request, { apiKey: 'k', fetchImpl: respond(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }) })],
      ['bad_key', generateText(request, { apiKey: 'k', fetchImpl: respond(401, {}) })],
      ['no_model', generateText(request, { apiKey: 'k', fetchImpl: respond(404, {}) })],
      ['busy', generateText(request, { apiKey: 'k', fetchImpl: respond(429, {}) })],
      ['service_error', generateText(request, { apiKey: 'k', fetchImpl: respond(500, 'oops') })],
      ['incomplete', generateText(request, { apiKey: 'k', fetchImpl: answer('half an', 'MAX_TOKENS') })],
      ['incomplete', generateText(request, { apiKey: 'k', fetchImpl: respond(200, { candidates: [] }) })],
      ['timeout', generateText(request, { apiKey: 'k', fetchImpl: async () => { throw new DOMException('slow', 'TimeoutError'); } })],
      ['failed', generateText(request, { apiKey: 'k', fetchImpl: async () => { throw new TypeError('fetch failed'); } })],
      ['failed', generateText(request, { apiKey: 'k', fetchImpl: respond(200, '<html>') })],
      ['bad_json', generateJson(request, { schema: {}, apiKey: 'k', fetchImpl: answer('not json') })],
    ];
    for (const [reason, promise] of cases) assert.equal(await reasonFor(promise), reason);
  });

  it('keeps the HTTP status but never the provider’s error text', async () => {
    try {
      await generateText(request, { apiKey: 'secret-key', fetchImpl: respond(500, { error: { message: 'secret-key leaked' } }) });
    } catch (error) {
      assert.equal(error.status, 500);
      assert.doesNotMatch(error.message, /secret/);
    }
  });
});
