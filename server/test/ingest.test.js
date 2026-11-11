// Access control and validation for the ingestion API. None of these reach Supabase
// or load the embedding model, so they run offline.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { UPLOAD_HEADER_VALUE } from '../src/app.js';
import { WebPageIngestor } from '../src/ingestion/WebPageIngestor.js';
import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

const UPLOAD = { 'X-Requested-With': UPLOAD_HEADER_VALUE };

function fileForm(name, contents = 'Never pay a stranger with gift cards.') {
  const form = new FormData();
  form.append('file', new Blob([contents]), name);
  return form;
}

describe('WebPageIngestor.parse', () => {
  const body = 'Scammers pretend to be from an organization you know. '.repeat(20);

  it('uses the main article, not teaser <article>s that come before it', () => {
    const html = `<html><head><title>How To Avoid a Scam</title></head><body>
      <nav>Home | Scams</nav>
      <article class="teaser"><h2>Related: Gift card scams</h2></article>
      <article class="teaser"><p>Related: Imposter scams</p></article>
      <main><article><h1>How To Avoid a Scam</h1><p>${body}</p><ul><li>Never pay with gift cards.</li></ul></article></main>
      <footer>Contact us</footer>
    </body></html>`;
    const [doc] = new WebPageIngestor('https://example.com/avoid?utm_source=x').parse(html);

    assert.equal(doc.source, 'How To Avoid a Scam');
    assert.match(doc.text, /Scammers pretend/);
    assert.match(doc.text, /Never pay with gift cards/);
    assert.doesNotMatch(doc.text, /Related:|Home \| Scams|Contact us/);
    assert.equal(doc.metadata.url, 'https://example.com/avoid'); // tracking query stripped
  });

  it('falls back to the page body when there is no article or main', () => {
    const [doc] = new WebPageIngestor('https://example.com/').parse(`<body><div><p>${body}</p></div></body>`);
    assert.match(doc.text, /Scammers pretend/);
  });

  it('returns nothing for a page without text', () => {
    assert.deepEqual(new WebPageIngestor('https://example.com/').parse('<body><script>x()</script></body>'), []);
  });
});

describe('ingestion API', () => {
  let t;
  let dev;
  before(async () => {
    t = await startTestServer();
    dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER);
  });
  after(() => t.close());

  it('asks anonymous visitors to log in', async () => {
    const c = t.client();
    assert.equal((await c.get('/api/ingest/sources')).status, 401);
    assert.equal((await c.post('/api/ingest/url', { url: 'https://example.com' })).status, 401);
    assert.equal((await c.post('/api/ingest/upload', fileForm('a.txt'), UPLOAD)).status, 401);
  });

  it('forbids End Users and Administrators', async () => {
    for (const role of [ROLES.END_USER, ROLES.ADMINISTRATOR]) {
      const c = t.client();
      await c.loginAs(t.db, role, `ingest-${role}`);
      assert.equal((await c.get('/api/ingest/sources')).status, 403);
      assert.equal((await c.post('/api/ingest/url', { url: 'https://example.com' })).status, 403);
      assert.equal((await c.post('/api/ingest/upload', fileForm('a.txt'), UPLOAD)).status, 403);
    }
  });

  it('rejects multipart uploads without the upload header (CSRF guard)', async () => {
    const res = await dev.post('/api/ingest/upload', fileForm('a.txt'));
    assert.equal(res.status, 415);
  });

  it('rejects unsupported file types', async () => {
    const res = await dev.post('/api/ingest/upload', fileForm('virus.exe'), UPLOAD);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /\.pdf, \.txt and \.md/);
  });

  it('requires a file', async () => {
    const form = new FormData();
    form.append('title', 'No file here');
    const res = await dev.post('/api/ingest/upload', form, UPLOAD);
    assert.equal(res.status, 400);
  });

  it('requires a valid public http(s) URL', async () => {
    for (const url of [undefined, '', 'not a url', 'ftp://example.com/file', 'http://localhost:3000/', 'http://192.168.1.1/']) {
      const res = await dev.post('/api/ingest/url', { url });
      assert.equal(res.status, 400, `expected 400 for ${url}`);
      assert.ok(res.body.error);
    }
  });

  it('explains when Supabase is not configured', { skip: Boolean(process.env.SUPABASE_URL) }, async () => {
    const res = await dev.get('/api/ingest/sources');
    assert.equal(res.status, 503);
    assert.match(res.body.error, /SUPABASE_URL/);
  });
});
