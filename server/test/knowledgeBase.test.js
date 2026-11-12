// Clear / reload / remove logic (Administrator story 11) with an in-memory store
// and a fake embedder, so it runs without Supabase or the embedding model.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addFile,
  clearAll,
  reloadAll,
  reloadSource,
  removeSource,
  SourceNotFoundError,
} from '../src/ingestion/knowledgeBase.js';
import { KnowledgeStoreError } from '../src/ingestion/knowledgeStore.js';

const embed = async (texts) => texts.map(() => [1, 0]);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5)); // a later ingested_at

/** Mimics knowledgeStore.js: chunk rows plus saved original files. */
function memoryStore() {
  const rows = new Map();
  const files = new Map();
  const sources = () => {
    const bySource = new Map();
    for (const row of rows.values()) {
      const s = bySource.get(row.source_key) ?? {
        sourceKey: row.source_key,
        source: row.source,
        sourceType: row.source_type,
        url: row.metadata.url,
        fileName: row.metadata.fileName,
        ingestedAt: row.ingested_at,
        chunks: 0,
      };
      s.chunks++;
      bySource.set(row.source_key, s);
    }
    return [...bySource.values()];
  };
  return {
    rows,
    files,
    async replaceSource(sourceKey, newRows, ingestedAt) {
      for (const row of newRows) rows.set(row.id, row);
      for (const [id, row] of rows) if (row.source_key === sourceKey && row.ingested_at < ingestedAt) rows.delete(id);
    },
    listSources: async () => sources(),
    getSource: async (key) => sources().find((s) => s.sourceKey === key) ?? null,
    saveOriginalFile: async (key, buffer) => void files.set(key, buffer),
    loadOriginalFile: async (key) => files.get(key) ?? null,
    async removeSource(key) {
      let n = 0;
      for (const [id, row] of rows) if (row.source_key === key) (rows.delete(id), n++);
      files.delete(key);
      return n;
    },
    async clearAll() {
      const result = { chunks: rows.size, files: files.size };
      rows.clear();
      files.clear();
      return result;
    },
  };
}

const contentsOf = (store, key) =>
  [...store.rows.values()].filter((r) => r.source_key === key).map((r) => r.content).join(' ');

describe('knowledge base operations', () => {
  it('saves the original of an uploaded file so it can be reloaded', async () => {
    const store = memoryStore();
    const result = await addFile({ buffer: Buffer.from('Hang up on fake IRS callers.'), fileName: 'irs.txt' }, { embed, store });
    assert.equal(result.chunks, 1);
    assert.equal(store.files.get('file:irs.txt').toString(), 'Hang up on fake IRS callers.');
  });

  it('reloads a file source from its saved original, keeping its title', async () => {
    const store = memoryStore();
    await addFile({ buffer: Buffer.from('Original text.'), fileName: 'tips.txt', title: 'Phone tips' }, { embed, store });

    // Simulate bad data in the knowledge base, then recover by reloading
    for (const row of store.rows.values()) row.content = 'CORRUPTED';
    await tick();
    const result = await reloadSource('file:tips.txt', { embed, store });

    assert.equal(result.source, 'Phone tips');
    assert.equal(contentsOf(store, 'file:tips.txt'), 'Original text.');
  });

  it('reports sources that cannot be reloaded and keeps their old passages', async () => {
    const store = memoryStore();
    await addFile({ buffer: Buffer.from('Good file.'), fileName: 'good.txt' }, { embed, store });
    await addFile({ buffer: Buffer.from('Old upload.'), fileName: 'old.txt' }, { embed, store });
    store.files.delete('file:old.txt'); // as if uploaded before originals were saved
    await tick();

    const results = await reloadAll({ embed, store });
    const byKey = Object.fromEntries(results.map((r) => [r.sourceKey, r]));

    assert.equal(byKey['file:good.txt'].ok, true);
    assert.equal(byKey['file:old.txt'].ok, false);
    assert.match(byKey['file:old.txt'].error, /Upload it again/);
    assert.equal(contentsOf(store, 'file:old.txt'), 'Old upload.');
  });

  it('stops reloading everything when Supabase itself fails', async () => {
    const store = memoryStore();
    await addFile({ buffer: Buffer.from('Text.'), fileName: 'a.txt' }, { embed, store });
    store.loadOriginalFile = async () => {
      throw new KnowledgeStoreError("Supabase couldn't load the original file: fetch failed.");
    };
    await assert.rejects(reloadAll({ embed, store }), KnowledgeStoreError);
  });

  it('reloading an unknown source is a not-found error', async () => {
    await assert.rejects(reloadSource('file:nope.txt', { embed, store: memoryStore() }), SourceNotFoundError);
  });

  it('removes one source and its saved file, leaving the others', async () => {
    const store = memoryStore();
    await addFile({ buffer: Buffer.from('Keep me.'), fileName: 'keep.txt' }, { embed, store });
    await addFile({ buffer: Buffer.from('Remove me.'), fileName: 'bad.txt' }, { embed, store });

    assert.deepEqual(await removeSource('file:bad.txt', { store }), { sourceKey: 'file:bad.txt', chunks: 1 });
    assert.equal(store.files.has('file:bad.txt'), false);
    assert.deepEqual((await store.listSources()).map((s) => s.sourceKey), ['file:keep.txt']);
    await assert.rejects(removeSource('file:bad.txt', { store }), SourceNotFoundError);
  });

  it('clears every passage and saved file', async () => {
    const store = memoryStore();
    await addFile({ buffer: Buffer.from('One.'), fileName: 'one.txt' }, { embed, store });
    await addFile({ buffer: Buffer.from('Two.'), fileName: 'two.txt' }, { embed, store });

    assert.deepEqual(await clearAll({ store }), { chunks: 2, files: 2 });
    assert.equal(store.rows.size, 0);
    assert.deepEqual(await reloadAll({ embed, store }), []);
  });
});
