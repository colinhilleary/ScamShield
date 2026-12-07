// Adding, editing, reloading, removing and clearing documents (Developer stories 5 and 6, Administrator
// story 11) with an in-memory catalog and chunk store and a fake embedder, so it runs without Supabase
// or the embedding model.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DatasetError } from '../src/errors.js';
import { EmbeddingError } from '../src/ingestion/embedder.js';
import { RawDocument } from '../src/ingestion/Ingestor.js';
import { createKnowledgeBase, ReloadError, statusOf } from '../src/ingestion/knowledgeBase.js';
import { UnreadableSourceError } from '../src/ingestion/preprocess.js';
import { SupabaseError } from '../src/supabase/client.js';

const embed = async (texts) => texts.map(() => [1, 0]);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5)); // a later ingested_at

/** A catalog and a chunk store that behave like the real ones, including "deleting a document deletes its chunks". */
function memoryDataset() {
  const docs = new Map();
  const files = new Map();
  const rows = new Map(); // chunk id -> row
  let nextId = 1;
  const missing = () => new DatasetError(404, 'Document not found.');
  const chunksOf = (id) => [...rows.values()].filter((row) => row.document_id === id);

  const chunks = {
    rows,
    async replaceSource(documentId, newRows, ingestedAt) {
      for (const row of newRows) rows.set(row.id, row);
      for (const [id, row] of rows) if (row.document_id === documentId && row.ingested_at < ingestedAt) rows.delete(id);
    },
  };

  const catalog = {
    docs,
    files,
    list: async () => [...docs.values()].map((doc) => ({ ...doc })),
    async get(id) {
      if (!docs.has(id)) throw missing();
      return { ...docs.get(id) };
    },
    async ensure({ sourceKey, sourceType, title, sourceUrl = '', category = '', description = '', enabled = true }) {
      const existing = [...docs.values()].find((doc) => doc.source_key === sourceKey);
      if (existing) {
        for (const [field, value] of Object.entries({ title, source_url: sourceUrl || undefined, category, description, enabled })) {
          if (value !== undefined && value !== '') existing[field] = value;
        }
        return { ...existing };
      }
      const doc = {
        id: nextId++, title, source_url: sourceUrl, category, description, enabled, revision: 1, file_version: 0, storage_path: null,
        original_filename: null, source_type: sourceType, source_key: sourceKey, processed_at: null, chunk_count: 0, process_error: null,
      };
      docs.set(doc.id, doc);
      return { ...doc };
    },
    async attachFile({ id, revision }, { filename, bytes }) {
      const doc = docs.get(id);
      if (!doc) throw missing();
      if (revision !== doc.revision) throw new DatasetError(409, 'This document changed. Reload it before saving again.');
      files.set(id, bytes);
      Object.assign(doc, { storage_path: `${id}/stored`, original_filename: filename, file_version: doc.file_version + 1, revision: doc.revision + 1 });
      return { ...doc };
    },
    async downloadFile({ id, original_filename }) {
      return files.has(id) ? { bytes: files.get(id), filename: original_filename } : null;
    },
    async setProcessing(id, { chunkCount, error }) {
      const doc = docs.get(id);
      if (!doc) throw missing();
      if (error === undefined) Object.assign(doc, { chunk_count: chunkCount, processed_at: new Date().toISOString(), process_error: null });
      else doc.process_error = error;
      return { ...doc };
    },
    async update(id, body) {
      const doc = docs.get(id);
      if (!doc) throw missing();
      if (body.revision !== doc.revision) throw new DatasetError(409, 'This document changed. Reload it before saving again.');
      const { revision, ...changes } = body;
      Object.assign(doc, changes, { revision: revision + 1 });
      return { ...doc };
    },
    async remove(id) {
      const doc = docs.get(id);
      if (!doc) throw missing();
      docs.delete(id);
      files.delete(id);
      for (const chunk of chunksOf(id)) rows.delete(chunk.id); // the database cascade
      return { ...doc };
    },
    async clear() {
      const result = { documents: docs.size, chunks: rows.size, files: files.size };
      docs.clear();
      files.clear();
      rows.clear();
      return result;
    },
  };
  return { catalog, chunks };
}

/** A web-page ingestor that never touches the network. */
const fakeWeb = (pageTitle = 'Fetched page title', text = 'Scammers pretend to be from the government.') => (url, { title } = {}) => ({
  url,
  title,
  sourceKey: `url:${url}`,
  load: async () => [new RawDocument(text, title || pageTitle, { sourceType: 'web_scrape', sourceKey: `url:${url}`, url })],
});

function knowledgeBase(overrides = {}) {
  const dataset = memoryDataset();
  const kb = createKnowledgeBase({ ...dataset, embed, makeWebIngestor: fakeWeb(), ...overrides });
  return { kb, ...dataset };
}

const textFile = (text, fileName = 'tips.txt', extra = {}) => ({ buffer: Buffer.from(text), fileName, ...extra });
const contentsOf = (chunks, documentId) =>
  [...chunks.rows.values()].filter((row) => row.document_id === documentId).map((row) => row.content).join(' ');

describe('statusOf', () => {
  it('is unprocessed, processed or failed', () => {
    assert.equal(statusOf({}), 'unprocessed');
    assert.equal(statusOf({ processed_at: '2026-11-12' }), 'processed');
    assert.equal(statusOf({ processed_at: '2026-11-12', process_error: 'boom' }), 'failed');
  });
});

describe('adding a file', () => {
  it('creates a document, stores the original, links the passages and marks it processed', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const { document, chunks: count } = await kb.addFile(textFile('Hang up on fake IRS callers.', 'irs.txt'));

    assert.equal(count, 1);
    assert.equal(document.title, 'irs.txt'); // defaults to the file name
    assert.equal(document.source_type, 'file');
    assert.equal(document.status, 'processed');
    assert.equal(document.chunk_count, 1);
    assert.equal(document.original_filename, 'irs.txt');
    assert.equal(catalog.files.get(document.id).toString(), 'Hang up on fake IRS callers.');
    assert.equal(contentsOf(chunks, document.id), 'Hang up on fake IRS callers.');
    assert.ok([...chunks.rows.values()].every((row) => row.document_id === document.id));
  });

  it('keeps the title, category, notes and included switch it is given', async () => {
    const { kb } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Text.', 'a.txt', { title: 'Phone tips', category: 'phone', description: 'Notes', enabled: false }));
    assert.deepEqual([document.title, document.category, document.description, document.enabled], ['Phone tips', 'phone', 'Notes', false]);
  });

  it('replaces the passages when the same file is added again, keeping one document', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const first = await kb.addFile(textFile('Scammers pretend to be from the government. '.repeat(60), 'gov.txt'));
    assert.ok(chunks.rows.size > 1);

    await tick();
    const second = await kb.addFile(textFile('Updated: just hang up.', 'gov.txt'));
    assert.equal(second.document.id, first.document.id);
    assert.equal(catalog.docs.size, 1);
    assert.equal(chunks.rows.size, 1);
    assert.equal(contentsOf(chunks, first.document.id), 'Updated: just hang up.');
  });

  it('leaves nothing behind when the file has no text', async () => {
    const { kb, catalog } = knowledgeBase();
    await assert.rejects(kb.addFile(textFile('   ', 'blank.txt')), /No text could be extracted/);
    assert.equal(catalog.docs.size, 0);
    assert.equal(catalog.files.size, 0);
  });

  it('does not create a document if the embedding model fails', async () => {
    const { kb, catalog } = knowledgeBase({ embed: async () => { throw new EmbeddingError('model unavailable'); } });
    await assert.rejects(kb.addFile(textFile('Some text.')), EmbeddingError);
    assert.equal(catalog.docs.size, 0);
  });
});

describe('adding a web page', () => {
  it('creates a url document titled after the page, with its web address', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const { document, chunks: count } = await kb.addUrl({ url: 'https://example.org/deepfakes' });

    assert.equal(count, 1);
    assert.equal(document.title, 'Fetched page title');
    assert.equal(document.source_type, 'url');
    assert.equal(document.source_url, 'https://example.org/deepfakes');
    assert.equal(document.status, 'processed');
    assert.equal(catalog.files.size, 0); // nothing to store for a web page
    assert.equal(chunks.rows.size, 1);
  });

  it('uses the title it is given instead of the page\'s own', async () => {
    const { kb } = knowledgeBase();
    const { document } = await kb.addUrl({ url: 'https://example.org/a', title: 'Deepfakes guide', category: 'ai' });
    assert.equal(document.title, 'Deepfakes guide');
    assert.equal(document.category, 'ai');
  });

  it('leaves nothing behind when the page cannot be read', async () => {
    const failing = () => ({ url: 'https://example.org/x', sourceKey: 'url:https://example.org/x', load: async () => { throw new Error('Fetching https://example.org/x failed with status 404'); } });
    const { kb, catalog } = knowledgeBase({ makeWebIngestor: failing });
    await assert.rejects(kb.addUrl({ url: 'https://example.org/x' }), /failed with status 404/);
    assert.equal(catalog.docs.size, 0);
  });
});

describe('editing', () => {
  it('changes a document\'s settings and returns it with its status', async () => {
    const { kb } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Text.'));
    const updated = await kb.update(document.id, { title: 'Renamed', enabled: false, revision: document.revision });
    assert.deepEqual([updated.title, updated.enabled, updated.status], ['Renamed', false, 'processed']);
  });

  it('refuses a stale revision', async () => {
    const { kb } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Text.'));
    await assert.rejects(kb.update(document.id, { title: 'x', revision: document.revision + 5 }), (e) => e.status === 409);
  });
});

describe('replacing a file', () => {
  it('swaps the file and the passages, keeping the title', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Old text.', 'guide.txt', { title: 'Guide' }));

    await tick();
    const result = await kb.replaceFile(document.id, { buffer: Buffer.from('New text.'), fileName: 'guide-v2.txt', revision: document.revision });
    assert.equal(result.document.title, 'Guide');
    assert.equal(result.document.original_filename, 'guide-v2.txt');
    assert.equal(result.document.file_version, 2);
    assert.equal(catalog.files.get(document.id).toString(), 'New text.');
    assert.equal(contentsOf(chunks, document.id), 'New text.');
  });

  it('refuses a stale revision, and leaves the old passages alone', async () => {
    const { kb, chunks } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Old text.'));
    await assert.rejects(
      kb.replaceFile(document.id, { buffer: Buffer.from('New text.'), fileName: 'new.txt', revision: document.revision + 1 }),
      (e) => e.status === 409,
    );
    assert.equal(contentsOf(chunks, document.id), 'Old text.');
  });

  it('refuses to replace the file of a web page', async () => {
    const { kb } = knowledgeBase();
    const { document } = await kb.addUrl({ url: 'https://example.org/a' });
    await assert.rejects(
      kb.replaceFile(document.id, { buffer: Buffer.from('x'), fileName: 'x.txt', revision: document.revision }),
      (e) => e.status === 400,
    );
  });
});

describe('reloading', () => {
  it('rebuilds a file document from its stored original, keeping its title', async () => {
    const { kb, chunks } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Original text.', 'tips.txt', { title: 'Phone tips' }));

    for (const row of chunks.rows.values()) row.content = 'CORRUPTED'; // bad data in the knowledge base
    await tick();
    const result = await kb.reload(document.id);

    assert.equal(result.document.title, 'Phone tips');
    assert.equal(result.document.status, 'processed');
    assert.equal(contentsOf(chunks, document.id), 'Original text.');
  });

  it('fetches a web page document again', async () => {
    let text = 'Version one of the page.';
    const { kb, chunks } = knowledgeBase({ makeWebIngestor: (url, options) => fakeWeb('Page', text)(url, options) });
    const { document } = await kb.addUrl({ url: 'https://example.org/a' });
    text = 'Version two of the page.';
    await tick();
    await kb.reload(document.id);
    assert.equal(contentsOf(chunks, document.id), 'Version two of the page.');
  });

  it('shows the failure on the document and keeps the old passages when the original is missing', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Old upload.', 'old.txt'));
    catalog.files.delete(document.id); // as if the stored file was lost
    await tick();

    await assert.rejects(kb.reload(document.id), (e) => e instanceof ReloadError && /Upload it again/.test(e.message));
    assert.equal(contentsOf(chunks, document.id), 'Old upload.');
    const shown = await kb.get(document.id);
    assert.equal(shown.status, 'failed');
    assert.match(shown.process_error, /Upload it again/);
  });

  it('a successful reload clears an earlier failure', async () => {
    const { kb, catalog } = knowledgeBase();
    const { document } = await kb.addFile(textFile('Text.'));
    const kept = catalog.files.get(document.id);
    catalog.files.delete(document.id);
    await assert.rejects(kb.reload(document.id), ReloadError);
    catalog.files.set(document.id, kept);
    await tick();
    assert.equal((await kb.reload(document.id)).document.status, 'processed');
  });

  it('reloading an unknown document is a 404', async () => {
    const { kb } = knowledgeBase();
    await assert.rejects(kb.reload(99), (e) => e instanceof DatasetError && e.status === 404);
  });
});

describe('reloading everything', () => {
  it('reports documents that cannot be reloaded and keeps their old passages', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const good = (await kb.addFile(textFile('Good file.', 'good.txt'))).document;
    const old = (await kb.addFile(textFile('Old upload.', 'old.txt'))).document;
    catalog.files.delete(old.id);
    await tick();

    const results = await kb.reloadAll();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    assert.equal(byId[good.id].ok, true);
    assert.equal(byId[old.id].ok, false);
    assert.match(byId[old.id].error, /Upload it again/);
    assert.equal(contentsOf(chunks, old.id), 'Old upload.');
  });

  it('stops when Supabase itself fails', async () => {
    const { kb, catalog } = knowledgeBase();
    await kb.addFile(textFile('Text.', 'a.txt'));
    catalog.downloadFile = async () => { throw new SupabaseError('Supabase could not be reached. Please try again.'); };
    await assert.rejects(kb.reloadAll(), SupabaseError);
  });

  it('stops when the embedding model fails', async () => {
    const dataset = memoryDataset();
    const ok = createKnowledgeBase({ ...dataset, embed, makeWebIngestor: fakeWeb() });
    await ok.addFile(textFile('Text.', 'a.txt'));
    const broken = createKnowledgeBase({ ...dataset, embed: async () => { throw new EmbeddingError('no model'); } });
    await assert.rejects(broken.reloadAll(), EmbeddingError);
  });

  it('has nothing to do when the dataset is empty', async () => {
    assert.deepEqual(await knowledgeBase().kb.reloadAll(), []);
  });
});

describe('removing and clearing', () => {
  it('removes one document with its file and passages, leaving the others', async () => {
    const { kb, catalog, chunks } = knowledgeBase();
    const keep = (await kb.addFile(textFile('Keep me.', 'keep.txt'))).document;
    const bad = (await kb.addFile(textFile('Remove me.', 'bad.txt'))).document;

    assert.deepEqual(await kb.remove(bad.id), { id: bad.id, title: 'bad.txt', chunks: 1 });
    assert.equal(catalog.files.has(bad.id), false);
    assert.equal(chunks.rows.size, 1);
    assert.deepEqual((await kb.list()).map((d) => d.id), [keep.id]);
    await assert.rejects(kb.remove(bad.id), (e) => e.status === 404);
  });

  it('clears every document, passage and file', async () => {
    const { kb, chunks } = knowledgeBase();
    await kb.addFile(textFile('One.', 'one.txt'));
    await kb.addUrl({ url: 'https://example.org/two' });

    assert.deepEqual(await kb.clearAll(), { documents: 2, chunks: 2, files: 1 });
    assert.equal(chunks.rows.size, 0);
    assert.deepEqual(await kb.reloadAll(), []);
  });
});

describe('cleaning (story 7)', () => {
  const BOT_CHECK = 'Checking your browser before accessing example.org. This process is automatic.';

  it('reports what cleaning changed when a document is added, replaced or reloaded', async () => {
    const { kb } = knowledgeBase();
    const added = await kb.addFile(textFile('Hang up if a caller asks you to pay\nwith gift cards.', 'pay.txt'));
    assert.equal(added.cleaning.linesJoined, 1);
    assert.equal(added.cleaning.charsBefore, 'Hang up if a caller asks you to pay\nwith gift cards.'.length);
    await tick();
    assert.ok((await kb.reload(added.document.id)).cleaning);
    const replaced = await kb.replaceFile(added.document.id, {
      buffer: Buffer.from('¡ Never pay with gift cards'), fileName: 'pay2.txt', revision: (await kb.get(added.document.id)).revision,
    });
    assert.equal(replaced.cleaning.bullets, 1);
    assert.ok((await kb.addUrl({ url: 'https://example.org/a' })).cleaning);
  });

  it('previews a file without adding, embedding or storing anything', async () => {
    let embedded = false;
    const { kb, catalog, chunks } = knowledgeBase({ embed: async (texts) => { embedded = true; return texts.map(() => [1]); } });
    const preview = await kb.preview({ file: { buffer: Buffer.from('Hang up if a caller asks you to pay\nwith gift cards.'), fileName: 'pay.txt' } });

    assert.equal(preview.kind, 'text');
    assert.equal(preview.before, 'Hang up if a caller asks you to pay\nwith gift cards.');
    assert.equal(preview.after, 'Hang up if a caller asks you to pay with gift cards.');
    assert.equal(preview.report.linesJoined, 1);
    assert.deepEqual(preview.passages, [{ text: 'Hang up if a caller asks you to pay with gift cards.', page: null }]);
    assert.equal(preview.passageCount, 1);
    assert.equal(preview.truncated, false);
    assert.equal(embedded, false);
    assert.equal(catalog.docs.size, 0);
    assert.equal(chunks.rows.size, 0);
  });

  it('previews a web page, and pasted text as plain text or Markdown', async () => {
    const { kb } = knowledgeBase();
    assert.equal((await kb.preview({ url: 'https://example.org/a' })).kind, 'web');
    const md = await kb.preview({ text: '# Title\nA wrapped line that goes\non here.', format: 'markdown' });
    assert.equal(md.kind, 'markdown');
    assert.equal(md.after, '# Title\nA wrapped line that goes on here.');
    assert.equal((await kb.preview({ text: 'Plain text.' })).kind, 'text');
  });

  it('marks pages of a PDF in the preview text', async () => {
    const pages = [1, 2].map((n) => ({ text: `Page ${n}: scammers often pretend to be from a bank or a government agency.`, page: n }));
    const fakePdf = () => ({
      sourceKey: 'file:x.pdf',
      load: async () => pages.map((p) => new RawDocument(p.text, 'X', { sourceType: 'file_upload', sourceKey: 'file:x.pdf', fileName: 'x.pdf', page: p.page })),
    });
    const { kb } = knowledgeBase({ makeFileIngestor: fakePdf });
    const preview = await kb.preview({ file: { buffer: Buffer.from('%PDF'), fileName: 'x.pdf' } });
    assert.equal(preview.kind, 'pdf');
    assert.match(preview.before, /^--- page 1 ---\nPage 1: scammers often pretend[^\n]*\n\n--- page 2 ---/);
    assert.deepEqual(preview.passages.map((p) => p.page), [1, 2]);
  });

  it('cuts a very long preview and says so', async () => {
    const { kb } = knowledgeBase();
    // Varied sentences: identical ones would rightly be collapsed by the duplicate-passage rule.
    const text = Array.from({ length: 2000 }, (_, i) => `Warning sign ${i}: a caller pretends to be from agency ${i} and demands payment today.`).join(' ');
    const preview = await kb.preview({ text });
    assert.equal(preview.truncated, true);
    assert.equal(preview.passages.length, 100);
    assert.ok(preview.passageCount > 100);
    assert.equal(preview.before.length, 60_000);
  });

  it('refuses a bot-check page, both in the preview and when adding, leaving nothing behind', async () => {
    const { kb, catalog } = knowledgeBase({ makeWebIngestor: fakeWeb('Just a moment', BOT_CHECK) });
    await assert.rejects(kb.preview({ url: 'https://example.org/a' }), UnreadableSourceError);
    await assert.rejects(kb.addUrl({ url: 'https://example.org/a' }), UnreadableSourceError);
    assert.equal(catalog.docs.size, 0);
  });
});

describe('Supabase round trips', () => {
  // Each catalog.get is a round trip to Supabase; adding, replacing and reloading reuse what they already read.
  function countingGets() {
    const setup = knowledgeBase();
    const get = setup.catalog.get;
    setup.reads = 0;
    setup.catalog.get = (id) => ((setup.reads += 1), get(id));
    return setup;
  }

  it('adding a file reads no document back', async () => {
    const setup = countingGets();
    await setup.kb.addFile(textFile('Hang up on fake IRS callers.'));
    assert.equal(setup.reads, 0);
  });

  it('replacing a file or reloading reads the document once', async () => {
    const setup = countingGets();
    const { document } = await setup.kb.addFile(textFile('Hang up on fake IRS callers.'));
    await setup.kb.replaceFile(document.id, { ...textFile('Never pay with gift cards.'), revision: document.revision });
    assert.equal(setup.reads, 1);
    await setup.kb.reload(document.id);
    assert.equal(setup.reads, 2);
  });

  it('reloading everything reads no document again after listing them', async () => {
    const setup = countingGets();
    await setup.kb.addFile(textFile('Hang up on fake IRS callers.'));
    await setup.kb.addUrl({ url: 'https://example.org/a' });
    await setup.kb.reloadAll();
    assert.equal(setup.reads, 0);
  });
});

describe('listing and downloading', () => {
  it('lists documents with a status', async () => {
    const { kb } = knowledgeBase();
    await kb.addFile(textFile('Text.'));
    const [doc] = await kb.list();
    assert.equal(doc.status, 'processed');
  });

  it('returns the stored file, or null if there is none', async () => {
    const { kb } = knowledgeBase();
    const file = (await kb.addFile(textFile('Stored text.', 'stored.txt'))).document;
    const page = (await kb.addUrl({ url: 'https://example.org/a' })).document;
    assert.equal((await kb.downloadFile(await kb.get(file.id))).bytes.toString(), 'Stored text.');
    assert.equal(await kb.downloadFile(page), null);
  });
});
