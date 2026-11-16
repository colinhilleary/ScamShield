// The ingestion pipeline with a fake embedder and an in-memory store, so it runs
// without Supabase or the embedding model.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FileIngestor } from '../src/ingestion/FileIngestor.js';
import { chunk, clean, ingest } from '../src/ingestion/pipeline.js';

const fakeEmbed = async (texts) => texts.map((text) => [text.length, 1]);

function memoryStore() {
  const rows = new Map();
  const replaced = [];
  return {
    rows,
    replaced,
    async replaceSource(documentId, newRows, ingestedAt) {
      replaced.push(documentId);
      for (const row of newRows) rows.set(row.id, row);
      for (const [id, row] of rows) {
        if (row.document_id === documentId && row.ingested_at < ingestedAt) rows.delete(id);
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
  it('stores one row per chunk with its embedding, source, metadata and document', async () => {
    const store = memoryStore();
    const result = await ingest(textFile('Hang up on callers who demand gift cards.', 'tips.txt', 'Phone tips'), {
      embed: fakeEmbed,
      store,
      documentId: 7,
    });

    const { cleaning, ...summary } = result;
    assert.deepEqual(summary, { source: 'Phone tips', sourceKey: 'file:tips.txt', chunks: 1, documentId: 7 });
    assert.equal(cleaning.charsBefore, 'Hang up on callers who demand gift cards.'.length); // the cleaning report comes back too
    const [row] = store.rows.values();
    assert.equal(row.document_id, 7);
    assert.equal(row.source_key, 'file:tips.txt');
    assert.equal(row.source, 'Phone tips');
    assert.equal(row.source_type, 'file_upload');
    assert.equal(row.content, 'Hang up on callers who demand gift cards.');
    assert.deepEqual(row.metadata, { fileName: 'tips.txt', chunk: 0 });
    assert.deepEqual(row.embedding, [row.content.length, 1]);
    assert.match(row.id, /^[0-9a-f]{32}$/);
  });

  it('replaces a document\'s chunks when it is ingested again', async () => {
    const store = memoryStore();
    await ingest(textFile('Scammers pretend to be from the government. '.repeat(60)), { embed: fakeEmbed, store, documentId: 1 });
    assert.ok(store.rows.size > 1);

    await new Promise((resolve) => setTimeout(resolve, 5)); // a later ingested_at
    await ingest(textFile('Updated: just hang up.'), { embed: fakeEmbed, store, documentId: 1 });
    assert.equal(store.rows.size, 1);
    assert.equal([...store.rows.values()][0].content, 'Updated: just hang up.');
  });

  it('only replaces the chunks of the document it is given', async () => {
    const store = memoryStore();
    await ingest(textFile('Document one.', 'one.txt'), { embed: fakeEmbed, store, documentId: 1 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await ingest(textFile('Document two.', 'two.txt'), { embed: fakeEmbed, store, documentId: 2 });
    assert.deepEqual([...store.rows.values()].map((row) => row.document_id).sort(), [1, 2]);
  });

  it('gives the same chunk the same id every time', async () => {
    const a = memoryStore();
    const b = memoryStore();
    await ingest(textFile('Same text.'), { embed: fakeEmbed, store: a, documentId: 1 });
    await ingest(textFile('Same text.'), { embed: fakeEmbed, store: b, documentId: 1 });
    assert.deepEqual([...a.rows.keys()], [...b.rows.keys()]);
  });

  it('refuses a source with no text', async () => {
    await assert.rejects(
      ingest(textFile('   '), { embed: fakeEmbed, store: memoryStore(), documentId: 1 }),
      /No text could be extracted/,
    );
  });
});

describe('ingest with a documentId function', () => {
  it('asks for the document only after the source is read and embedded, with its title and key', async () => {
    const store = memoryStore();
    const steps = [];
    const embed = async (texts) => (steps.push('embed'), fakeEmbed(texts));

    const result = await ingest(textFile('Text to store.', 'tips.txt', 'Phone tips'), {
      embed,
      store,
      documentId: async (info) => {
        steps.push('documentId');
        assert.deepEqual(info, { source: 'Phone tips', sourceKey: 'file:tips.txt' });
        return 42;
      },
    });

    assert.deepEqual(steps, ['embed', 'documentId']);
    assert.equal(result.documentId, 42);
    assert.deepEqual(store.replaced, [42]);
    assert.equal([...store.rows.values()][0].document_id, 42);
  });

  it('never asks for a document when there is nothing to store', async () => {
    let asked = false;
    const documentId = () => { asked = true; return 1; };
    await assert.rejects(ingest(textFile('  '), { embed: fakeEmbed, store: memoryStore(), documentId }), /No text/);
    await assert.rejects(
      ingest(textFile('Some text.'), { embed: async () => { throw new Error('model down'); }, store: memoryStore(), documentId }),
      /model down/,
    );
    assert.equal(asked, false);
  });

  it('stops before storing if the document cannot be created', async () => {
    const store = memoryStore();
    await assert.rejects(
      ingest(textFile('Some text.'), { embed: fakeEmbed, store, documentId: async () => { throw new Error('no catalog'); } }),
      /no catalog/,
    );
    assert.equal(store.rows.size, 0);
  });
});
