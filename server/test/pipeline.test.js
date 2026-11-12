// The ingestion pipeline with a fake embedder and an in-memory store, so it runs
// without Supabase or the embedding model.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FileIngestor } from '../src/ingestion/FileIngestor.js';
import { chunk, clean, ingest } from '../src/ingestion/pipeline.js';

const fakeEmbed = async (texts) => texts.map((text) => [text.length, 1]);

function memoryStore() {
  const rows = new Map();
  return {
    rows,
    async replaceSource(sourceKey, newRows, ingestedAt) {
      for (const row of newRows) rows.set(row.id, row);
      for (const [id, row] of rows) {
        if (row.source_key === sourceKey && row.ingested_at < ingestedAt) rows.delete(id);
      }
    },
  };
}

const textFile = (text, fileName = 'notes.txt', title) =>
  new FileIngestor({ buffer: Buffer.from(text), fileName, title });

describe('clean and chunk', () => {
  it('re-joins hyphenated words and collapses whitespace', () => {
    assert.equal(clean('gift   card scam-\nmers\n\n\n\nhang up'), 'gift card scammers\n\nhang up');
  });

  it('keeps short text as one chunk and splits long text with overlap', () => {
    assert.deepEqual(chunk('short'), ['short']);
    const pieces = chunk('Never send gift cards to strangers. '.repeat(100));
    assert.ok(pieces.length > 1);
    assert.ok(pieces.every((piece) => piece.length <= 800));
  });
});

describe('ingest', () => {
  it('stores one row per chunk with its embedding, source and metadata', async () => {
    const store = memoryStore();
    const result = await ingest(textFile('Hang up on callers who demand gift cards.', 'tips.txt', 'Phone tips'), {
      embed: fakeEmbed,
      store,
    });

    assert.deepEqual(result, { source: 'Phone tips', sourceKey: 'file:tips.txt', chunks: 1 });
    const [row] = store.rows.values();
    assert.equal(row.source_key, 'file:tips.txt');
    assert.equal(row.source, 'Phone tips');
    assert.equal(row.source_type, 'file_upload');
    assert.equal(row.content, 'Hang up on callers who demand gift cards.');
    assert.deepEqual(row.metadata, { fileName: 'tips.txt', chunk: 0 });
    assert.deepEqual(row.embedding, [row.content.length, 1]);
    assert.match(row.id, /^[0-9a-f]{32}$/);
  });

  it('replaces a source when it is ingested again', async () => {
    const store = memoryStore();
    await ingest(textFile('Scammers pretend to be from the government. '.repeat(60)), { embed: fakeEmbed, store });
    assert.ok(store.rows.size > 1);

    await new Promise((resolve) => setTimeout(resolve, 5)); // a later ingested_at
    await ingest(textFile('Updated: just hang up.'), { embed: fakeEmbed, store });
    assert.equal(store.rows.size, 1);
    assert.equal([...store.rows.values()][0].content, 'Updated: just hang up.');
  });

  it('gives the same chunk the same id every time', async () => {
    const a = memoryStore();
    const b = memoryStore();
    await ingest(textFile('Same text.'), { embed: fakeEmbed, store: a });
    await ingest(textFile('Same text.'), { embed: fakeEmbed, store: b });
    assert.deepEqual([...a.rows.keys()], [...b.rows.keys()]);
  });

  it('refuses a source with no text', async () => {
    await assert.rejects(ingest(textFile('   '), { embed: fakeEmbed, store: memoryStore() }), /No text could be extracted/);
  });
});
