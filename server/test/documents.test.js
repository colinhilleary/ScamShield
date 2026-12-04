// The documents API (/api/documents): access control, validation and error handling. The knowledge base
// behind it is a recording fake, so none of these reach Supabase or the embedding model.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { UPLOAD_HEADER_VALUE } from '../src/app.js';
import { DatasetError } from '../src/errors.js';
import { EmbeddingError } from '../src/ingestion/embedder.js';
import { ReloadError } from '../src/ingestion/knowledgeBase.js';
import { NoTextError } from '../src/ingestion/pipeline.js';
import { UnreadableSourceError } from '../src/ingestion/preprocess.js';
import { PageFetchError } from '../src/ingestion/WebPageIngestor.js';
import { ROLES } from '../src/roles.js';
import { SupabaseError } from '../src/supabase/client.js';
import { startTestServer } from './helpers.js';

const UPLOAD = { 'X-Requested-With': UPLOAD_HEADER_VALUE };

function fileForm(name, contents = 'Never pay a stranger with gift cards.', fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([contents]), name);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
}

const doc = (id = 1, extra = {}) => ({ id, title: 'Money Smart', status: 'processed', revision: 1, chunk_count: 3, ...extra });

/** A knowledge base that records its calls and returns canned answers. */
function fakeKnowledge(overrides = {}) {
  const calls = [];
  const record = (name, result) => async (...args) => {
    calls.push([name, ...args]);
    return typeof result === 'function' ? result(...args) : result;
  };
  return {
    calls,
    list: record('list', [doc()]),
    get: record('get', (id) => doc(id)),
    addFile: record('addFile', { document: doc(), chunks: 3 }),
    addUrl: record('addUrl', { document: doc(2, { source_type: 'url' }), chunks: 2 }),
    update: record('update', (id, body) => doc(id, body)),
    replaceFile: record('replaceFile', { document: doc(1, { revision: 3 }), chunks: 4 }),
    reload: record('reload', { document: doc(), chunks: 3 }),
    reloadAll: record('reloadAll', [{ id: 1, title: 'Money Smart', ok: true, chunks: 3 }]),
    remove: record('remove', (id) => ({ id, title: 'Money Smart', chunks: 3 })),
    clearAll: record('clearAll', { documents: 2, chunks: 5, files: 1 }),
    downloadFile: record('downloadFile', { bytes: Buffer.from('Stored text.'), filename: 'guide.txt' }),
    preview: record('preview', { source: 'Notes', kind: 'text', report: { linesJoined: 1 }, before: 'a\nb', after: 'a b', truncated: false, passageCount: 1, passages: [{ text: 'a b', page: null }] }),
    ...overrides,
  };
}

describe('documents API access', () => {
  let t;
  let knowledge;
  before(async () => {
    knowledge = fakeKnowledge();
    t = await startTestServer({ knowledge });
  });
  after(() => t.close());

  const calls = [
    ['GET', '/api/documents'],
    ['GET', '/api/documents/1'],
    ['GET', '/api/documents/1/file'],
    ['POST', '/api/documents/url', { url: 'https://example.org/a' }],
    ['POST', '/api/documents/upload', () => fileForm('a.txt'), UPLOAD],
    ['POST', '/api/documents/1/file', () => fileForm('a.txt', 'x', { revision: '1' }), UPLOAD],
    ['POST', '/api/documents/reload', {}],
    ['POST', '/api/documents/1/reload', {}],
    ['PATCH', '/api/documents/1', { title: 'x', revision: 1 }],
    ['DELETE', '/api/documents/1', {}], // like the website, send a JSON body even when there is nothing to say
    ['POST', '/api/documents/clear', { confirm: 'CLEAR' }],
    ['POST', '/api/documents/preview', { text: 'Hang up on the caller.' }],
  ];
  const send = (client, [method, path, body, headers]) => client.raw(method, path, typeof body === 'function' ? body() : body, headers);

  it('asks anonymous visitors to log in', async () => {
    const c = t.client();
    for (const call of calls) assert.equal((await send(c, call)).status, 401, call[1]);
  });

  it('forbids End Users', async () => {
    const c = t.client();
    await c.loginAs(t.db, ROLES.END_USER, 'docs-end-user');
    for (const call of calls) assert.equal((await send(c, call)).status, 403, call[1]);
    assert.equal(knowledge.calls.length, 0);
  });

  it('lets Developers and Administrators use everything except clear', async () => {
    for (const role of [ROLES.DEVELOPER, ROLES.ADMINISTRATOR]) {
      const c = t.client();
      await c.loginAs(t.db, role, `docs-${role}`);
      for (const call of calls.filter(([, path]) => !path.endsWith('/clear'))) {
        const { status } = await send(c, call);
        assert.ok(status < 300, `${role} ${call[0]} ${call[1]} -> ${status}`);
      }
    }
  });

  it('lets only Administrators clear everything', async () => {
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'clear-dev');
    knowledge.calls.length = 0;
    assert.equal((await dev.post('/api/documents/clear', { confirm: 'CLEAR' })).status, 403);
    assert.equal(knowledge.calls.length, 0);

    const admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR, 'clear-admin');
    const res = await admin.post('/api/documents/clear', { confirm: 'CLEAR' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { documents: 2, chunks: 5, files: 1 });
  });

  it('refuses to clear without the typed confirmation', async () => {
    const admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR, 'clear-confirm');
    knowledge.calls.length = 0;
    for (const body of [{}, { confirm: 'clear' }, { confirm: true }]) {
      const res = await admin.post('/api/documents/clear', body);
      assert.equal(res.status, 400);
      assert.match(res.body.error, /CLEAR/);
    }
    assert.equal(knowledge.calls.length, 0);
  });

  it('no longer has the old ingest, knowledge and dataset routes', async () => {
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'old-routes');
    for (const path of ['/api/ingest/url', '/api/ingest/upload', '/api/knowledge/reload', '/api/knowledge/clear', '/api/dev/documents']) {
      assert.equal((await dev.post(path, { url: 'https://example.org' })).status, 404, path);
    }
  });
});

describe('documents API requests', () => {
  let t;
  let knowledge;
  let dev;
  before(async () => {
    knowledge = fakeKnowledge();
    t = await startTestServer({ knowledge });
    dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER);
  });
  after(() => t.close());
  const last = () => knowledge.calls.at(-1);

  describe('listing and reading', () => {
    it('lists documents', async () => {
      const res = await dev.get('/api/documents');
      assert.deepEqual(res.body, { documents: [doc()] });
    });

    it('reads one document', async () => {
      const res = await dev.get('/api/documents/7');
      assert.equal(res.body.document.id, 7);
    });

    it('rejects an invalid document id', async () => {
      for (const id of ['abc', '0', '-1', '1.5', '01', '99999999999999999999']) {
        const res = await dev.get(`/api/documents/${id}`);
        assert.equal(res.status, 400, id);
        assert.match(res.body.error, /Invalid document ID/);
      }
    });
  });

  describe('uploading a file', () => {
    it('adds PDF, text and Markdown files', async () => {
      for (const name of ['guide.pdf', 'notes.txt', 'README.md', 'UPPER.PDF']) {
        const res = await dev.post('/api/documents/upload', fileForm(name), UPLOAD);
        assert.equal(res.status, 201, name);
        assert.deepEqual(res.body, { document: doc(), chunks: 3 });
        const [, args] = last();
        assert.equal(args.fileName, name);
        assert.equal(args.buffer.toString(), 'Never pay a stranger with gift cards.');
      }
    });

    it('passes along the title, category, notes and included switch', async () => {
      await dev.post('/api/documents/upload', fileForm('a.txt', 'x', { title: ' Phone tips ', category: 'phone', description: 'Notes', enabled: 'false' }), UPLOAD);
      const [, args] = last();
      assert.deepEqual(
        [args.title, args.category, args.description, args.enabled],
        ['Phone tips', 'phone', 'Notes', false],
      );
    });

    it('leaves settings that were not given undefined, so defaults apply', async () => {
      await dev.post('/api/documents/upload', fileForm('a.txt', 'x', { title: '   ', enabled: 'true' }), UPLOAD);
      const [, args] = last();
      assert.deepEqual([args.title, args.category, args.description, args.enabled], [undefined, undefined, undefined, true]);
    });

    it('rejects multipart uploads without the upload header (CSRF guard)', async () => {
      assert.equal((await dev.post('/api/documents/upload', fileForm('a.txt'))).status, 415);
    });

    it('rejects unsupported file types', async () => {
      const res = await dev.post('/api/documents/upload', fileForm('virus.exe'), UPLOAD);
      assert.equal(res.status, 400);
      assert.match(res.body.error, /\.pdf, \.txt and \.md/);
    });

    it('requires a file', async () => {
      const form = new FormData();
      form.append('title', 'No file here');
      const res = await dev.post('/api/documents/upload', form, UPLOAD);
      assert.equal(res.status, 400);
      assert.match(res.body.error, /Attach a file/);
    });

    it('rejects files over the size limit', async () => {
      const res = await dev.post('/api/documents/upload', fileForm('big.txt', 'x'.repeat(25 * 1024 * 1024 + 1)), UPLOAD);
      assert.equal(res.status, 400);
      assert.match(res.body.error, /25 MB/);
    });
  });

  describe('adding a web page', () => {
    it('adds a page and passes along its settings', async () => {
      const res = await dev.post('/api/documents/url', {
        url: '  https://example.org/deepfakes  ', title: 'Deepfakes', category: 'ai', description: 'n', enabled: false,
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.chunks, 2);
      assert.deepEqual(last(), ['addUrl', { url: 'https://example.org/deepfakes', title: 'Deepfakes', category: 'ai', description: 'n', enabled: false }]);
    });

    it('requires a valid public http(s) address', async () => {
      for (const url of [undefined, '', '   ', 5, 'not a url', 'ftp://example.com/file', 'http://localhost:3000/', 'http://192.168.1.1/']) {
        const res = await dev.post('/api/documents/url', { url });
        assert.equal(res.status, 400, `expected 400 for ${url}`);
        assert.ok(res.body.error);
      }
    });
  });

  describe('editing and removing', () => {
    it('edits a document', async () => {
      const res = await dev.raw('PATCH', '/api/documents/3', { title: 'Renamed', enabled: false, revision: 2 });
      assert.equal(res.status, 200);
      assert.deepEqual(last(), ['update', 3, { title: 'Renamed', enabled: false, revision: 2 }]);
      assert.equal(res.body.document.title, 'Renamed');
    });

    it('removes a document', async () => {
      const res = await dev.raw('DELETE', '/api/documents/4', {});
      assert.deepEqual(res.body, { id: 4, title: 'Money Smart', chunks: 3 });
    });
  });

  describe('replacing a file', () => {
    it('needs the revision, then replaces the file', async () => {
      for (const revision of [undefined, 'abc', '0', '1.5']) {
        const fields = revision === undefined ? {} : { revision };
        const res = await dev.post('/api/documents/5/file', fileForm('new.txt', 'x', fields), UPLOAD);
        assert.equal(res.status, 400, String(revision));
        assert.match(res.body.error, /revision/);
      }
      const res = await dev.post('/api/documents/5/file', fileForm('new.pdf', 'new text', { revision: '2' }), UPLOAD);
      assert.equal(res.status, 200);
      const [name, id, args] = last();
      assert.equal(name, 'replaceFile');
      assert.equal(id, 5);
      assert.equal(args.revision, 2);
      assert.equal(args.fileName, 'new.pdf');
      assert.equal(args.buffer.toString(), 'new text');
    });

    it('needs the upload header and a supported file', async () => {
      assert.equal((await dev.post('/api/documents/5/file', fileForm('a.txt', 'x', { revision: '1' }))).status, 415);
      assert.equal((await dev.post('/api/documents/5/file', fileForm('a.exe', 'x', { revision: '1' }), UPLOAD)).status, 400);
      const noFile = new FormData();
      noFile.append('revision', '1');
      assert.equal((await dev.post('/api/documents/5/file', noFile, UPLOAD)).status, 400);
    });
  });

  describe('reloading', () => {
    it('reloads one document', async () => {
      const res = await dev.post('/api/documents/6/reload', {});
      assert.equal(res.status, 200);
      assert.deepEqual(last(), ['reload', 6]);
    });

    it('reloads every document', async () => {
      const res = await dev.post('/api/documents/reload', {});
      assert.deepEqual(res.body, { results: [{ id: 1, title: 'Money Smart', ok: true, chunks: 3 }] });
    });
  });

  describe('downloading', () => {
    it('sends the stored original as an attachment', async () => {
      const res = await dev.get('/api/documents/1/file');
      assert.equal(res.status, 200);
      assert.equal(res.body, 'Stored text.');
      assert.match(res.headers.get('content-type'), /^text\/plain/);
      assert.match(res.headers.get('content-disposition'), /^attachment; filename="document\.txt"; filename\*=UTF-8''guide\.txt$/);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
    });

    it('answers 404 when no file was stored', async () => {
      const own = await startTestServer({ knowledge: fakeKnowledge({ downloadFile: async () => null }) });
      const c = own.client();
      await c.loginAs(own.db, ROLES.DEVELOPER);
      const res = await c.get('/api/documents/1/file');
      assert.equal(res.status, 404);
      assert.match(res.body.error, /No file/);
      await own.close();
    });
  });
});

describe('documents API errors', () => {
  const failing = async (error, run) => {
    const knowledge = fakeKnowledge({
      get: async () => { throw error; },
      list: async () => { throw error; },
      addUrl: async () => { throw error; },
    });
    const t = await startTestServer({ knowledge });
    const c = t.client();
    await c.loginAs(t.db, ROLES.DEVELOPER);
    try {
      return await run(c);
    } finally {
      await t.close();
    }
  };

  it('uses the status of a dataset error', async () => {
    for (const status of [400, 404, 409, 413]) {
      const res = await failing(new DatasetError(status, 'Dataset says no.'), (c) => c.get('/api/documents/1'));
      assert.equal(res.status, status);
      assert.deepEqual(res.body, { error: 'Dataset says no.' });
    }
  });

  it('answers 422 for a page that is a bot check instead of an article', async () => {
    const res = await failing(new UnreadableSourceError('That website showed a bot check instead of the article.'), (c) => c.post('/api/documents/url', { url: 'https://example.org/a' }));
    assert.equal(res.status, 422);
    assert.match(res.body.error, /bot check/);
  });

  it('answers 400 for a document that cannot be reloaded', async () => {
    const res = await failing(new ReloadError("Its original file wasn't stored. Upload it again."), (c) => c.get('/api/documents/1'));
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Upload it again/);
  });

  it('explains when Supabase or the embedding model is unavailable (HTTP 503)', async (t) => {
    t.mock.method(console, 'error', () => {});
    for (const error of [new SupabaseError('Supabase could not be reached. Please try again.'), new EmbeddingError('Could not load the embedding model: offline')]) {
      const res = await failing(error, (c) => c.get('/api/documents'));
      assert.equal(res.status, 503);
      assert.equal(res.body.error, error.message);
    }
  });

  it('keeps the status Supabase errors carry', async () => {
    const res = await failing(new SupabaseError('This document changed. Reload it before saving again.', { status: 409 }), (c) => c.get('/api/documents/1'));
    assert.equal(res.status, 409);
  });

  it('says a source had no readable text', async () => {
    const res = await failing(new NoTextError(), (c) => c.post('/api/documents/url', { url: 'https://example.org/a' }));
    assert.equal(res.status, 422);
    assert.match(res.body.error, /Scanned/);
  });

  it('says a web page could not be read', async () => {
    for (const error of [
      new PageFetchError('Fetching https://example.org/a failed with status 404'),
      new PageFetchError('Expected an HTML page but got "application/pdf"'),
      new Error('fetch failed'),
    ]) {
      const { message } = error;
      const res = await failing(error, (c) => c.post('/api/documents/url', { url: 'https://example.org/a' }));
      assert.equal(res.status, 502, message);
      assert.match(res.body.error, /Could not read that page/);
    }
  });

  it('hides the details of an unexpected error', async (t) => {
    t.mock.method(console, 'error', () => {});
    const res = await failing(new Error('secret internal detail'), (c) => c.get('/api/documents'));
    assert.equal(res.status, 500);
    assert.doesNotMatch(res.body.error, /secret/);
  });
});

describe('preview cleaning API (story 7)', () => {
  let t;
  let knowledge;
  let dev;
  before(async () => {
    knowledge = fakeKnowledge();
    t = await startTestServer({ knowledge });
    dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'preview-dev');
  });
  after(() => t.close());
  const last = () => knowledge.calls.at(-1);

  it('previews an uploaded file', async () => {
    const res = await dev.post('/api/documents/preview', fileForm('guide.pdf', 'pdf bytes'), UPLOAD);
    assert.equal(res.status, 200);
    assert.equal(res.body.after, 'a b');
    const [name, args] = last();
    assert.equal(name, 'preview');
    assert.equal(args.file.fileName, 'guide.pdf');
    assert.equal(args.file.buffer.toString(), 'pdf bytes');
  });

  it('previews a web page, checking the address first', async () => {
    assert.equal((await dev.post('/api/documents/preview', { url: ' https://example.org/a ' })).status, 200);
    assert.deepEqual(last(), ['preview', { url: 'https://example.org/a' }]);
    for (const url of ['not a url', 'http://localhost:3000/', 'ftp://example.com/x']) {
      assert.equal((await dev.post('/api/documents/preview', { url })).status, 400, url);
    }
  });

  it('previews pasted text, as plain text unless Markdown is asked for', async () => {
    await dev.post('/api/documents/preview', { text: 'Some\ntext' });
    assert.deepEqual(last(), ['preview', { text: 'Some\ntext', format: 'text' }]);
    await dev.post('/api/documents/preview', { text: '# Title', format: 'markdown' });
    assert.deepEqual(last(), ['preview', { text: '# Title', format: 'markdown' }]);
    await dev.post('/api/documents/preview', { text: 'x', format: 'html' });
    assert.equal(last()[1].format, 'text');
  });

  it('needs something to preview, a supported file type and the upload header', async () => {
    for (const body of [{}, { text: '   ' }, { url: '' }, { text: 5 }]) {
      const res = await dev.post('/api/documents/preview', body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.match(res.body.error, /file, a web address, or some text|Send/);
    }
    assert.equal((await dev.post('/api/documents/preview', fileForm('virus.exe'), UPLOAD)).status, 400);
    assert.equal((await dev.post('/api/documents/preview', fileForm('a.txt'))).status, 415);
  });
});

describe('preview cleaning without Supabase or the embedding model', () => {
  it('works with the real knowledge base, since nothing is stored', async () => {
    const server = await startTestServer(); // the real knowledge base, with no Supabase settings
    const c = server.client();
    await c.loginAs(server.db, ROLES.DEVELOPER);
    const res = await c.post('/api/documents/preview', { text: 'Hang up if a caller asks you to pay\nwith gift cards.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.after, 'Hang up if a caller asks you to pay with gift cards.');
    assert.equal(res.body.report.linesJoined, 1);
    assert.equal(res.body.passageCount, 1);
    await server.close();
  });
});

describe('documents API without Supabase', () => {
  it('explains what to set', { skip: Boolean(process.env.SUPABASE_URL) }, async (t) => {
    t.mock.method(console, 'error', () => {});
    const server = await startTestServer(); // the real knowledge base, with no Supabase settings
    const c = server.client();
    await c.loginAs(server.db, ROLES.DEVELOPER);
    for (const res of [
      await c.get('/api/documents'),
      await c.post('/api/documents/upload', fileForm('tips.txt'), UPLOAD),
    ]) {
      assert.equal(res.status, 503);
      assert.match(res.body.error, /SUPABASE_URL/);
    }
    await server.close();
  });
});
