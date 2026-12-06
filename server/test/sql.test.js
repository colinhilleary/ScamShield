// The Supabase migrations, run against a real Postgres engine (PGlite, with pgvector) so the
// catalog functions, the chunk link and the search function are tested without a Supabase project.
// Supabase's own pieces are stubbed: its roles, and the storage.buckets table the bucket migration writes to.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');
const migrationFiles = readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort();
const sqlOf = (name) => readFileSync(path.join(migrationsDir, migrationFiles.find((f) => f.includes(name))), 'utf8');

const CATALOG = 'dataset_catalog';
const LINK = 'link_knowledge_to_catalog';
const PERFORMANCE = 'api_performance';

/** An empty database with Supabase roles and optional legacy Data API grants. */
async function newProject({ automaticGrants = true } = {}) {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema extensions;
    grant usage on schema public, extensions to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  `);
  if (automaticGrants) {
    await db.exec(`
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    `);
  }
  return db;
}

const runMigrations = async (db, names) => {
  for (const name of names) await db.exec(sqlOf(name));
};

/** A 384-number vector that is 1 at `index` and 0 elsewhere: identical indexes are a perfect match. */
const vec = (index) => `[${Array.from({ length: 384 }, (_, i) => (i === index ? 1 : 0)).join(',')}]`;

const rpc = async (db, fn, args) => {
  const { rows } = await db.query(`select public.${fn}($1::bigint, $2::integer, $3::jsonb) as r`, args);
  return rows[0].r;
};
const save = (db, id, revision, metadata) =>
  rpc(db, 'scamshield_save_dataset_source', [id, revision, JSON.stringify(metadata)]);
const attach = (db, id, revision, file) =>
  rpc(db, 'scamshield_attach_dataset_file', [id, revision, JSON.stringify(file)]);

const expectCode = async (promise, code) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`);
    return true;
  });
};

const insertChunk = (db, { id, documentId, sourceKey, content, index }) =>
  db.query(
    `insert into public.knowledge_chunks (id, document_id, source_key, source, source_type, content, metadata, embedding)
     values ($1, $2, $3, 'chunk-time title', 'file_upload', $4, '{"page": 3}', $5::extensions.vector)`,
    [id, documentId, sourceKey, content, vec(index)],
  );

describe('migrations', () => {
  it('apply and can be rerun on projects without automatic Data API grants', async (t) => {
    const db = await newProject({ automaticGrants: false });
    t.after(() => db.close());
    await runMigrations(db, ['knowledge_base', 'knowledge_files', CATALOG, LINK, PERFORMANCE]);
    await db.exec('set role service_role');
    const { rows } = await db.query('select count(*)::int as n from public.scamshield_dataset_documents');
    assert.equal(rows[0].n, 0);
    const doc = await save(db, null, null, { title: 'Test document', source_key: 'file:test.txt' });
    await insertChunk(db, { id: 'test-chunk', documentId: doc.id, sourceKey: doc.source_key, content: 'Test content.', index: 0 });
    await db.exec('reset role');
    await runMigrations(db, [CATALOG, LINK, PERFORMANCE]);
    await db.exec('set role service_role');
    const result = await db.query('select id from public.match_knowledge_chunks($1::extensions.vector, 1)', [vec(0)]);
    assert.deepEqual(result.rows, [{ id: 'test-chunk' }]);
  });

  it('upgrade a catalog table made by the earlier dataset.sql', async () => {
    const db = await newProject();
    await runMigrations(db, ['knowledge_base', 'knowledge_files']);
    // The earlier version of the table: no source_type, source_key or processing columns, and a PDF-only function.
    await db.exec(`
      create table public.scamshield_dataset_documents (
        id bigint generated always as identity primary key,
        title text not null, source_url text not null default '', category text not null default '',
        description text not null default '', enabled boolean not null default true,
        revision integer not null default 1, file_version integer not null default 0,
        storage_path text, original_filename text, file_size bigint, sha256 text,
        created_at timestamptz not null default now(), updated_at timestamptz not null default now()
      );
      insert into public.scamshield_dataset_documents (title) values ('Existing document');
      create function public.scamshield_attach_dataset_pdf(p_id bigint, p_expected_revision integer, p_file jsonb)
        returns jsonb language sql as 'select ''{}''::jsonb';
    `);
    await runMigrations(db, [CATALOG, LINK]);
    const { rows } = await db.query('select title, source_type, chunk_count from public.scamshield_dataset_documents');
    assert.deepEqual(rows, [{ title: 'Existing document', source_type: 'file', chunk_count: 0 }]);
    const { rows: gone } = await db.query(`select 1 from pg_proc where proname = 'scamshield_attach_dataset_pdf'`);
    assert.equal(gone.length, 0);
  });
});

it('summarizes the full performance window and keeps telemetry private to the backend', async (t) => {
  const db = await newProject();
  t.after(() => db.close());
  await runMigrations(db, [PERFORMANCE]);
  const summarize = async (since, asOf) => {
    const { rows } = await db.query('select public.scamshield_performance_summary($1, $2) as metrics', [since, asOf]);
    return rows[0].metrics;
  };

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    await expectCode(db.query('select * from public.scamshield_api_performance'), '42501');
    await expectCode(summarize('2026-12-03T00:00:00Z', '2026-12-04T00:00:00Z'), '42501');
  }

  await db.exec(`
    set role service_role;
    insert into public.scamshield_api_performance (completed_at, area, response_ms, http_status, retrieval_unavailable)
    select '2026-12-04T00:00:00Z'::timestamptz - ms * interval '1 ms', 'quiz', ms, 200, false
    from generate_series(1, 19) as ms;
    insert into public.scamshield_api_performance (completed_at, area, response_ms, http_status, retrieval_unavailable)
    values ('2026-12-04T00:00:00Z', 'chat', 100, 503, false),
           ('2026-12-02T12:00:00Z', 'chat', 200, 504, false),
           ('2026-12-02T11:00:00Z', 'chat', 50, 200, true),
           ('2026-12-04T00:00:01Z', 'chat', 300, 500, false);
  `);
  const day = await summarize('2026-12-03T00:00:00Z', '2026-12-04T00:00:00Z');
  assert.deepEqual(day.summary, { requests: 20, avgMs: 15, p95Ms: 19, failures: 1, retrievalFallbacks: 0 });
  assert.deepEqual(day.byArea.map(({ area, requests, failures }) => [area, requests, failures]),
    [['chat', 1, 1], ['quiz', 19, 0]]);
  const week = await summarize('2026-11-27T00:00:00Z', '2026-12-04T00:00:00Z');
  assert.equal(week.summary.retrievalFallbacks, 1);
  assert.deepEqual(week.recentFailures.map(({ status, completedAt }) => [status, completedAt]), [
    [503, Date.parse('2026-12-04T00:00:00Z')], [504, Date.parse('2026-12-02T12:00:00Z')],
  ]);
  const empty = await summarize('2026-12-05T00:00:00Z', '2026-12-06T00:00:00Z');
  assert.deepEqual(empty, { summary: { requests: 0, avgMs: null, p95Ms: null, failures: 0, retrievalFallbacks: 0 },
    byArea: [], recentFailures: [] });
});

describe('dataset catalog functions', () => {
  let db;
  before(async () => {
    db = await newProject();
    await runMigrations(db, ['knowledge_base', 'knowledge_files', CATALOG, LINK]);
    await db.exec('set role service_role');
  });
  after(() => db.close());

  const meta = { title: 'Money Smart', source_url: 'https://example.com/ms', category: 'guide', description: 'notes', enabled: true };

  it('creates a document with revision 1 and no file', async () => {
    const doc = await save(db, null, null, { ...meta, source_type: 'url', source_key: 'url:https://example.com/ms' });
    assert.equal(doc.revision, 1);
    assert.equal(doc.file_version, 0);
    assert.equal(doc.enabled, true);
    assert.equal(doc.source_type, 'url');
    assert.equal(doc.source_key, 'url:https://example.com/ms');
    assert.equal(doc.chunk_count, 0);
    assert.equal(doc.processed_at, null);
    assert.equal(doc.storage_path, null);
  });

  it('defaults source_type to file and allows a document without a source key', async () => {
    const doc = await save(db, null, null, { title: 'Plain' });
    assert.equal(doc.source_type, 'file');
    assert.equal(doc.source_key, null);
    assert.equal(doc.category, '');
  });

  it('edits with the right revision, ignoring source_type and source_key', async () => {
    const doc = await save(db, null, null, { ...meta, title: 'Editable', source_key: 'file:edit.pdf' });
    const edited = await save(db, doc.id, 1, { ...meta, title: 'Renamed', enabled: false, source_key: 'file:other.pdf' });
    assert.equal(edited.revision, 2);
    assert.equal(edited.title, 'Renamed');
    assert.equal(edited.enabled, false);
    assert.equal(edited.source_key, 'file:edit.pdf');
  });

  it('refuses a stale revision (PT409) and a missing document (PT404)', async () => {
    const doc = await save(db, null, null, { ...meta, title: 'Locked' });
    await save(db, doc.id, 1, { ...meta, title: 'Locked v2' });
    await expectCode(save(db, doc.id, 1, meta), 'PT409');
    await expectCode(save(db, 999999, 1, meta), 'PT404');
  });

  it('refuses two documents with the same source key', async () => {
    await save(db, null, null, { title: 'First', source_key: 'file:dup.pdf' });
    await expectCode(save(db, null, null, { title: 'Second', source_key: 'file:dup.pdf' }), '23505');
  });

  it('records a stored file, bumping file_version and revision', async () => {
    const doc = await save(db, null, null, { ...meta, title: 'With file' });
    const file = { storage_path: `${doc.id}/abc.pdf`, original_filename: 'guide.pdf', file_size: 1234, sha256: 'a'.repeat(64) };
    const attached = await attach(db, doc.id, 1, file);
    assert.equal(attached.file_version, 1);
    assert.equal(attached.revision, 2);
    assert.equal(attached.storage_path, file.storage_path);
    assert.equal(attached.original_filename, 'guide.pdf');
    assert.equal(Number(attached.file_size), 1234);
    await expectCode(attach(db, doc.id, 1, file), 'PT409');
    await expectCode(attach(db, 999999, 1, file), 'PT404');
    await expectCode(attach(db, doc.id, 2, { ...file, sha256: 'not-hex' }), '23514');
  });

  it('rejects bad data with table checks', async () => {
    await expectCode(save(db, null, null, { title: '   ' }), '23514');
    await expectCode(save(db, null, null, { title: 'Bad type', source_type: 'ftp' }), '23514');
  });

  it('keeps the browser-facing roles out', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec('reset role');
      await db.exec(`set role ${role}`);
      await expectCode(db.query('select * from public.scamshield_dataset_documents'), '42501');
      await expectCode(save(db, null, null, meta), '42501');
    }
    await db.exec('reset role');
    await db.exec('set role service_role');
  });
});

describe('knowledge base link and search', () => {
  let db;
  let money;
  let deepfakes;
  before(async () => {
    db = await newProject({ automaticGrants: false });
    await runMigrations(db, ['knowledge_base', 'knowledge_files', CATALOG, LINK]);
    await db.exec('set role service_role');
    money = await save(db, null, null, { title: 'Money Smart', source_key: 'file:money.pdf' });
    deepfakes = await save(db, null, null, {
      title: 'Deepfakes guide', source_url: 'https://example.org/deepfakes', source_type: 'url', source_key: 'url:https://example.org/deepfakes',
    });
    await insertChunk(db, { id: 'm1', documentId: money.id, sourceKey: 'file:money.pdf', content: 'Never pay with gift cards.', index: 0 });
    await insertChunk(db, { id: 'm2', documentId: money.id, sourceKey: 'file:money.pdf', content: 'Hang up and call back.', index: 1 });
    await insertChunk(db, { id: 'd1', documentId: deepfakes.id, sourceKey: 'url:https://example.org/deepfakes', content: 'Voices can be faked.', index: 2 });
  });
  after(() => db.close());

  const search = async (index, count = 5) =>
    (await db.query('select * from public.match_knowledge_chunks($1::extensions.vector, $2::int)', [vec(index), count])).rows;

  it('needs every chunk to belong to a document', async () => {
    await expectCode(
      db.query(`insert into public.knowledge_chunks (id, source_key, source, source_type, content, embedding)
                values ('x', 'k', 's', 't', 'c', $1::extensions.vector)`, [vec(9)]),
      '23502',
    );
    await expectCode(insertChunk(db, { id: 'orphan', documentId: 424242, sourceKey: 'k', content: 'c', index: 9 }), '23503');
  });

  it('returns the closest chunks first, with the catalog title and web address', async () => {
    const rows = await search(2);
    assert.equal(rows[0].id, 'd1');
    assert.equal(rows[0].source, 'Deepfakes guide');
    assert.equal(rows[0].source_url, 'https://example.org/deepfakes');
    assert.equal(rows[0].document_id, deepfakes.id);
    assert.equal(rows[0].similarity, 1);
    assert.deepEqual(rows[0].metadata, { page: 3 });
    assert.equal(rows.length, 3);
  });

  it('caps the number of results', async () => {
    assert.equal((await search(0, 1)).length, 1);
  });

  it('uses the catalog title, so renaming a document changes its citations', async () => {
    await save(db, money.id, 1, { title: 'Money Smart (2021)', enabled: true });
    assert.equal((await search(0))[0].source, 'Money Smart (2021)');
  });

  it('leaves out chunks of documents that are switched off, and brings them back when switched on', async () => {
    await save(db, money.id, 2, { title: 'Money Smart (2021)', enabled: false });
    assert.deepEqual((await search(0)).map((r) => r.id), ['d1']);
    await save(db, money.id, 3, { title: 'Money Smart (2021)', enabled: true });
    assert.equal((await search(0)).length, 3);
  });

  it('deletes a document\'s chunks with it', async () => {
    const temp = await save(db, null, null, { title: 'Temporary', source_key: 'file:temp.txt' });
    await insertChunk(db, { id: 't1', documentId: temp.id, sourceKey: 'file:temp.txt', content: 'x', index: 5 });
    await db.query('delete from public.scamshield_dataset_documents where id = $1', [temp.id]);
    const { rows } = await db.query(`select 1 from public.knowledge_chunks where id = 't1'`);
    assert.equal(rows.length, 0);
  });

  it('keeps the match function away from the browser-facing roles', async () => {
    await db.exec('reset role');
    await db.exec('set role anon');
    await expectCode(search(0), '42501');
    await db.exec('reset role');
    await db.exec('set role service_role');
  });
});

describe('backfill of sources ingested before the catalog', () => {
  it('gives each old source a catalog row and links its chunks', async () => {
    const db = await newProject();
    await runMigrations(db, ['knowledge_base', 'knowledge_files', CATALOG]); // the state before the link migration

    const legacy = (id, sourceKey, source, sourceType, metadata, ingestedAt, index) =>
      db.query(
        `insert into public.knowledge_chunks (id, source_key, source, source_type, content, metadata, embedding, ingested_at)
         values ($1, $2, $3, $4, 'text', $5::jsonb, $6::extensions.vector, $7)`,
        [id, sourceKey, source, sourceType, JSON.stringify(metadata), vec(index), ingestedAt],
      );
    await legacy('a1', 'file:old.pdf', 'Old guide', 'file_upload', { fileName: 'old.pdf', page: 1 }, '2026-11-01T10:00:00Z', 0);
    await legacy('a2', 'file:old.pdf', 'Old guide', 'file_upload', { fileName: 'old.pdf', page: 2 }, '2026-11-02T10:00:00Z', 1);
    await legacy('b1', 'url:https://example.org/page', 'Web page', 'web_scrape', { url: 'https://example.org/page' }, '2026-11-03T10:00:00Z', 2);
    await legacy('c1', 'file:untitled.txt', '', 'file_upload', { fileName: 'untitled.txt' }, '2026-11-03T11:00:00Z', 3);

    await runMigrations(db, [LINK]);

    const { rows } = await db.query(
      `select title, source_url, source_type, source_key, enabled, chunk_count, processed_at is not null as processed
       from public.scamshield_dataset_documents order by source_key`);
    assert.deepEqual(rows, [
      { title: 'Old guide', source_url: '', source_type: 'file', source_key: 'file:old.pdf', enabled: true, chunk_count: 2, processed: true },
      { title: 'file:untitled.txt', source_url: '', source_type: 'file', source_key: 'file:untitled.txt', enabled: true, chunk_count: 1, processed: true },
      { title: 'Web page', source_url: 'https://example.org/page', source_type: 'url', source_key: 'url:https://example.org/page', enabled: true, chunk_count: 1, processed: true },
    ]);

    const { rows: unlinked } = await db.query('select 1 from public.knowledge_chunks where document_id is null');
    assert.equal(unlinked.length, 0);
    const { rows: linked } = await db.query(
      `select count(*)::int as n from public.knowledge_chunks c join public.scamshield_dataset_documents d
       on d.id = c.document_id and d.source_key = c.source_key`);
    assert.equal(linked[0].n, 4);

    const { rows: views } = await db.query(`select 1 from pg_views where viewname = 'knowledge_sources'`);
    assert.equal(views.length, 0); // the old per-source view is replaced by the catalog
    await db.close();
  });
});
