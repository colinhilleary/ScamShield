// The dataset catalog service (services/dataset.js) against a fake Supabase, so its logic runs offline.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { DatasetError } from '../src/errors.js';
import { checkRevision, createDatasetService, findSetupProblem, validateMetadata } from '../src/services/dataset.js';
import { SupabaseError } from '../src/supabase/client.js';
import { fakeSupabase } from './fakeSupabase.js';

const pdf = (text = '%PDF-1.4 hello') => Buffer.from(text);

describe('validateMetadata', () => {
  it('trims text and fills in defaults', () => {
    assert.deepEqual(validateMetadata({ title: '  Money Smart  ' }), {
      title: 'Money Smart', source_url: '', category: '', description: '', enabled: true,
    });
  });

  it('keeps stored values for fields an edit leaves out', () => {
    const current = { title: 'Old', category: 'guide', description: 'notes', enabled: false, source_url: 'https://example.com/a' };
    const result = validateMetadata({ title: 'New', revision: 3 }, current);
    assert.deepEqual(result, { title: 'New', source_url: 'https://example.com/a', category: 'guide', description: 'notes', enabled: false });
  });

  it('rejects bad input with a message to show', () => {
    const bad = (body) => assert.throws(() => validateMetadata(body), (e) => e instanceof DatasetError && e.status === 400);
    bad(null);
    bad([]);
    bad({ title: '' });
    bad({ title: 'x'.repeat(201) });
    bad({ title: 'ok', category: 'x'.repeat(81) });
    bad({ title: 'ok', enabled: 'yes' });
    bad({ title: 'ok', secret: 'field' });
    bad({ title: 'ok', source_url: 'ftp://example.com' });
    bad({ title: 'ok', source_url: 'https://user:pass@example.com' });
    bad({ title: 5 });
  });
});

describe('checkRevision', () => {
  it('needs the revision the editor last saw', () => {
    assert.doesNotThrow(() => checkRevision(2, { revision: 2 }));
    assert.throws(() => checkRevision(undefined, { revision: 2 }), (e) => e.status === 400);
    assert.throws(() => checkRevision(1, { revision: 2 }), (e) => e.status === 409);
  });
});

describe('findSetupProblem', () => {
  /** A client whose two lookups (the catalog, then the chunks) answer as given. */
  const clientAnswering = (...answers) => {
    const queue = [...answers];
    return { from: () => ({ select: () => ({ limit: async () => queue.shift() }) }) };
  };
  const fine = { data: [], error: null };

  it('is null when the catalog and the linked chunks table are both there', async () => {
    assert.equal(await findSetupProblem(() => clientAnswering(fine, fine)), null);
  });

  it('says to run the migrations when the catalog table is missing', async () => {
    const problem = await findSetupProblem(() => clientAnswering({ data: null, error: { code: '42P01', message: 'relation does not exist' } }));
    assert.match(problem, /server\/supabase\/migrations/);
  });

  it('says to run the link migration when the chunks have no document_id yet', async () => {
    const problem = await findSetupProblem(() => clientAnswering(fine, { data: null, error: { code: '42703', message: 'column document_id does not exist' } }));
    assert.match(problem, /server\/supabase\/migrations/);
  });

  it('reports an unreachable Supabase, and a client that cannot even be built', async () => {
    assert.match(await findSetupProblem(() => clientAnswering({ data: null, error: { message: 'TypeError: fetch failed' } })), /could not be reached/);
    assert.match(await findSetupProblem(() => { throw new SupabaseError('Use a Supabase server secret key.'); }), /server secret key/);
    assert.match(await findSetupProblem(() => { throw new Error('boom'); }), /Could not check Supabase: boom/);
  });

  it('gives up after its deadline instead of waiting for a dead network', async () => {
    const hanging = { from: () => ({ select: () => ({ limit: () => new Promise(() => {}) }) }) };
    const started = Date.now();
    const problem = await findSetupProblem(() => hanging, { timeoutMs: 30 });
    assert.match(problem, /didn't answer within 0\.03 seconds/);
    assert.ok(Date.now() - started < 1000);
  });
});

describe('createDatasetService', () => {
  let fake;
  let catalog;
  beforeEach(() => {
    fake = fakeSupabase();
    catalog = createDatasetService({ db: () => fake });
  });

  it('creates a document, and finds it again by its source key', async () => {
    const doc = await catalog.create({ title: 'Guide' }, { sourceType: 'url', sourceKey: 'url:https://example.com/' });
    assert.equal(doc.revision, 1);
    assert.equal(doc.source_type, 'url');
    assert.equal((await catalog.getByKey('url:https://example.com/')).id, doc.id);
    assert.equal(await catalog.getByKey('url:nope'), null);
  });

  it('answers 404 for a missing document', async () => {
    await assert.rejects(catalog.get(99), (e) => e instanceof DatasetError && e.status === 404);
  });

  it('lists documents, most recently changed first', async () => {
    const a = await catalog.create({ title: 'A' });
    await new Promise((resolve) => setTimeout(resolve, 3));
    const b = await catalog.create({ title: 'B' });
    assert.deepEqual((await catalog.list()).map((d) => d.id), [b.id, a.id]);
  });

  describe('update', () => {
    it('saves with the right revision and bumps it', async () => {
      const doc = await catalog.create({ title: 'Guide', category: 'tips' });
      const saved = await catalog.update(doc.id, { title: 'Guide 2', enabled: false, revision: 1 });
      assert.equal(saved.revision, 2);
      assert.equal(saved.title, 'Guide 2');
      assert.equal(saved.enabled, false);
      assert.equal(saved.category, 'tips'); // untouched
    });

    it('refuses a stale revision with 409', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      await catalog.update(doc.id, { title: 'Guide 2', revision: 1 });
      await assert.rejects(catalog.update(doc.id, { title: 'Guide 3', revision: 1 }), (e) => e.status === 409);
    });

    it('needs a revision and valid settings', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      await assert.rejects(catalog.update(doc.id, { title: 'No revision' }), (e) => e.status === 400);
      await assert.rejects(catalog.update(doc.id, { title: '', revision: 1 }), (e) => e.status === 400);
    });
  });

  describe('ensure', () => {
    const file = { sourceKey: 'file:tips.pdf', sourceType: 'file', title: 'Tips' };

    it('creates the document the first time', async () => {
      const doc = await catalog.ensure({ ...file, category: 'phone', enabled: false });
      assert.deepEqual([doc.title, doc.category, doc.enabled, doc.source_type], ['Tips', 'phone', false, 'file']);
    });

    it('returns the existing document, unchanged, when nothing new is given', async () => {
      const first = await catalog.ensure(file);
      const again = await catalog.ensure({ sourceKey: file.sourceKey, sourceType: 'file' });
      assert.equal(again.id, first.id);
      assert.equal(again.revision, 1);
      assert.equal(fake.state.docs.length, 1);
    });

    it('applies details that are given for an existing document, and keeps the rest', async () => {
      const first = await catalog.ensure({ ...file, category: 'phone' });
      const again = await catalog.ensure({ ...file, title: 'Tips (2026)' });
      assert.equal(again.id, first.id);
      assert.equal(again.title, 'Tips (2026)');
      assert.equal(again.category, 'phone');
      assert.equal(again.revision, 2);
    });

    it('survives two people adding the same source at once', async () => {
      const winner = await catalog.create({ title: 'Tips' }, { sourceType: 'file', sourceKey: file.sourceKey });
      // The lookup misses (the other request hasn't committed yet), then the insert hits the unique key.
      let first = true;
      const racing = createDatasetService({
        db: () => ({
          ...fake,
          from: (table) => {
            const query = fake.from(table);
            if (first) {
              first = false;
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
            }
            return query;
          },
        }),
      });
      assert.equal((await racing.ensure(file)).id, winner.id);
      assert.equal(fake.state.docs.length, 1);
    });
  });

  describe('attachFile', () => {
    it('stores the file, records it, and bumps file_version and revision', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      const updated = await catalog.attachFile(doc, { filename: 'Guide.PDF', bytes: pdf(), contentType: 'application/pdf' });

      assert.equal(updated.file_version, 1);
      assert.equal(updated.revision, 2);
      assert.equal(updated.original_filename, 'Guide.PDF');
      assert.equal(updated.file_size, pdf().length);
      assert.match(updated.sha256, /^[0-9a-f]{64}$/);
      assert.match(updated.storage_path, new RegExp(`^${doc.id}/[0-9a-f-]{36}\\.pdf$`));
      assert.equal(fake.state.uploads[0].contentType, 'application/pdf');
      assert.ok(fake.state.objects.has(`knowledge-files/${updated.storage_path}`));
    });

    it('removes the file it replaces', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      const first = await catalog.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('one') });
      const second = await catalog.attachFile(first, { filename: 'b.txt', bytes: Buffer.from('two') });
      assert.equal(second.file_version, 2);
      assert.equal(fake.state.objects.has(`knowledge-files/${first.storage_path}`), false);
      assert.equal(fake.state.objects.has(`knowledge-files/${second.storage_path}`), true);
    });

    it('rejects an empty file, a huge file and an unsafe name before storing anything', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      const attach = (file) => catalog.attachFile(doc, file);
      await assert.rejects(attach({ filename: 'a.txt', bytes: Buffer.alloc(0) }), (e) => e.status === 400);
      await assert.rejects(attach({ filename: 'a.txt', bytes: Buffer.alloc(25 * 1024 * 1024 + 1) }), (e) => e.status === 413);
      for (const filename of ['../a.txt', 'dir/a.txt', 'a\\b.txt', '', 'x'.repeat(201)]) {
        await assert.rejects(attach({ filename, bytes: Buffer.from('x') }), (e) => e.status === 400, filename);
      }
      assert.equal(fake.state.uploads.length, 0);
    });

    it('refuses a document that changed since the caller read it, and keeps no file', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      await catalog.update(doc.id, { title: 'Renamed', revision: 1 });
      await assert.rejects(catalog.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('x') }), (e) => e.status === 409);
      assert.equal(fake.state.objects.size, 0);
    });

    it('cleans up the stored file if the database rejects the record', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      // Someone else changes the document between our check and our save.
      const racing = createDatasetService({
        db: () => ({ ...fake, rpc: async (name, args) => fake.rpc(name, { ...args, p_expected_revision: args.p_expected_revision + 7 }) }),
      });
      await assert.rejects(racing.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('x') }), (e) => e.status === 409);
      assert.equal(fake.state.objects.size, 0);
    });

    it('reports a storage failure', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      fake.state.failNext = { upload: { status: 500, message: 'boom' } };
      await assert.rejects(catalog.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('x') }), SupabaseError);
    });
  });

  describe('downloadFile', () => {
    it('returns the stored bytes and original name', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      const updated = await catalog.attachFile(doc, { filename: 'notes.md', bytes: Buffer.from('# Hello') });
      const stored = await catalog.downloadFile(updated);
      assert.equal(stored.bytes.toString(), '# Hello');
      assert.equal(stored.filename, 'notes.md');
    });

    it('returns null when no file was stored, or the stored object is gone', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      assert.equal(await catalog.downloadFile(doc), null);
      const updated = await catalog.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('x') });
      fake.state.objects.delete(`knowledge-files/${updated.storage_path}`);
      assert.equal(await catalog.downloadFile(updated), null);
    });
  });

  describe('setProcessing', () => {
    it('records a success without changing the revision, and returns the document', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      await catalog.setProcessing(doc.id, { error: 'earlier failure' });
      const stored = await catalog.setProcessing(doc.id, { chunkCount: 12 });
      assert.deepEqual(stored, await catalog.get(doc.id));
      assert.equal(stored.chunk_count, 12);
      assert.equal(stored.process_error, null);
      assert.ok(stored.processed_at);
      assert.equal(stored.revision, 1);
    });

    it('records a failure, keeping the earlier passage count', async () => {
      const doc = await catalog.create({ title: 'Guide' });
      await catalog.setProcessing(doc.id, { chunkCount: 4 });
      await catalog.setProcessing(doc.id, { error: 'x'.repeat(2000) });
      const stored = await catalog.get(doc.id);
      assert.equal(stored.process_error.length, 1000);
      assert.equal(stored.chunk_count, 4);
    });

    it('reports a document that no longer exists', async () => {
      await assert.rejects(catalog.setProcessing(99, { chunkCount: 1 }), (e) => e.status === 404);
    });
  });

  it('removes a document and its stored file', async () => {
    const doc = await catalog.create({ title: 'Guide' });
    const updated = await catalog.attachFile(doc, { filename: 'a.txt', bytes: Buffer.from('x') });
    const removed = await catalog.remove(doc.id);
    assert.equal(removed.id, doc.id);
    assert.equal(fake.state.docs.length, 0);
    assert.equal(fake.state.objects.has(`knowledge-files/${updated.storage_path}`), false);
    await assert.rejects(catalog.remove(doc.id), (e) => e.status === 404);
  });

  it('clears every document and every stored file, including files inside folders', async () => {
    const a = await catalog.create({ title: 'A' });
    const b = await catalog.create({ title: 'B' });
    await catalog.attachFile(a, { filename: 'a.txt', bytes: Buffer.from('1') });
    await catalog.attachFile(b, { filename: 'b.txt', bytes: Buffer.from('2') });
    await catalog.setProcessing(a.id, { chunkCount: 3 });
    await catalog.setProcessing(b.id, { chunkCount: 4 });
    fake.state.objects.set('knowledge-files/stray.pdf', Buffer.from('orphan')); // a file with no document

    assert.deepEqual(await catalog.clear(), { documents: 2, chunks: 7, files: 3 });
    assert.equal(fake.state.docs.length, 0);
    assert.equal(fake.state.objects.size, 0);
  });

  it('reports a Supabase failure as a SupabaseError', async () => {
    fake.state.failNext = { table: 'scamshield_dataset_documents', error: { code: '42P01', message: 'relation does not exist' } };
    await assert.rejects(catalog.list(), (e) => e instanceof SupabaseError && /migrations/.test(e.message));
  });
});
