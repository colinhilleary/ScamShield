// Chat retrieval (End User story 1) with a fake embedder and search, so it runs
// without Supabase or the embedding model.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MATCH_COUNT, MIN_SIMILARITY, createRetriever } from '../src/services/ragPipeline.js';

const QUESTION_VECTOR = [0.1, 0.2, 0.3];
const fakeEmbed = async () => QUESTION_VECTOR;

const row = (overrides) => ({
  id: 'a1',
  document_id: 7,
  source: 'Money Smart for Older Adults',
  source_key: 'file:money_smart.pdf',
  content: 'Never pay a stranger with gift cards.',
  metadata: { fileName: 'money_smart.pdf', page: 12, chunk: 0 },
  similarity: 0.8,
  ...overrides,
});

describe('createRetriever', () => {
  it('reports not_configured, without embedding, when Supabase is not set up', async () => {
    let embedded = false;
    const retrieve = createRetriever({
      isConfigured: () => false,
      embedQuestion: async () => { embedded = true; return QUESTION_VECTOR; },
      search: async () => assert.fail('should not search'),
    });
    assert.deepEqual(await retrieve('Is this a scam?'), { passages: [], status: 'not_configured' });
    assert.equal(embedded, false);
  });

  it('searches with the question embedding and turns rows into passages', async () => {
    let searchedWith;
    const retrieve = createRetriever({
      isConfigured: () => true,
      embedQuestion: fakeEmbed,
      search: async (vector, count) => {
        searchedWith = { vector, count };
        return [
          row(),
          row({ id: 'b1', document_id: 8, source: 'Deepfakes guide', source_key: 'url:https://example.org/deepfakes',
            content: 'Scammers can fake a relative\'s voice.', metadata: { url: 'https://example.org/deepfakes', chunk: 0 },
            similarity: 0.6 }),
        ];
      },
    });

    const { passages, status } = await retrieve('Can someone fake my grandson\'s voice?');
    assert.equal(status, 'connected');
    assert.deepEqual(searchedWith, { vector: QUESTION_VECTOR, count: MATCH_COUNT });
    assert.deepEqual(passages, [
      { source_key: 'file:money_smart.pdf', document_id: 7, title: 'Money Smart for Older Adults', source_url: '', page: 12,
        content: 'Never pay a stranger with gift cards.', similarity: 0.8 },
      { source_key: 'url:https://example.org/deepfakes', document_id: 8, title: 'Deepfakes guide', source_url: 'https://example.org/deepfakes',
        page: undefined, content: 'Scammers can fake a relative\'s voice.', similarity: 0.6 },
    ]);
  });

  it('leaves out chunks below the similarity threshold', async () => {
    const retrieve = createRetriever({
      isConfigured: () => true,
      embedQuestion: fakeEmbed,
      search: async () => [row({ similarity: MIN_SIMILARITY }), row({ id: 'low', similarity: MIN_SIMILARITY - 0.01 })],
    });
    const { passages, status } = await retrieve('Hello!');
    assert.equal(status, 'connected');
    assert.equal(passages.length, 1);
  });

  it('takes the web address from the catalog row, falling back to the chunk metadata', async () => {
    const retrieve = createRetriever({
      isConfigured: () => true,
      embedQuestion: fakeEmbed,
      search: async () => [
        row({ source_url: 'https://catalog.example/web-address', metadata: { url: 'https://chunk.example/old', chunk: 0 } }),
        row({ id: 'c1', source_url: '', metadata: { url: 'https://chunk.example/old', chunk: 1 } }),
        row({ id: 'd1', source_url: '', metadata: { chunk: 2 } }),
      ],
    });
    const { passages } = await retrieve('Where is this from?');
    assert.deepEqual(passages.map((p) => p.source_url), ['https://catalog.example/web-address', 'https://chunk.example/old', '']);
  });

  it('gives up after the time limit instead of leaving the chat waiting', async (t) => {
    t.mock.method(console, 'error', () => {});
    const never = new Promise(() => {}); // a search that never answers
    const retrieve = createRetriever({
      isConfigured: () => true,
      embedQuestion: async () => never,
      search: async () => [],
      timeoutMs: 20,
    });
    const started = Date.now();
    assert.deepEqual(await retrieve('Is this a scam?'), { passages: [], status: 'unavailable' });
    assert.ok(Date.now() - started < 1000);

    const slowSearch = createRetriever({ isConfigured: () => true, embedQuestion: fakeEmbed, search: () => never, timeoutMs: 20 });
    assert.deepEqual(await slowSearch('Is this a scam?'), { passages: [], status: 'unavailable' });
  });

  it('reports unavailable instead of throwing when the search fails', async (t) => {
    t.mock.method(console, 'error', () => {}); // keep the expected log out of the test output
    for (const failing of [
      { embedQuestion: async () => { throw new Error('model download failed'); }, search: async () => [] },
      { embedQuestion: fakeEmbed, search: async () => { throw new Error('Supabase is down'); } },
    ]) {
      const retrieve = createRetriever({ isConfigured: () => true, ...failing });
      assert.deepEqual(await retrieve('Is this a scam?'), { passages: [], status: 'unavailable' });
    }
  });
});
