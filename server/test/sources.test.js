// /api/sources/:id/file: anyone can download the original file of a document the chatbot cites,
// but only while that document is switched on. The knowledge base is a fake, so nothing reaches Supabase.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { DatasetError } from '../src/errors.js';
import { startTestServer } from './helpers.js';

const DOCUMENTS = {
  1: { id: 1, title: 'Money Smart', enabled: true },
  2: { id: 2, title: 'Old guide', enabled: false },
  3: { id: 3, title: 'Web page only', enabled: true },
};

function fakeKnowledge() {
  return {
    async get(id) {
      if (!DOCUMENTS[id]) throw new DatasetError(404, 'Document not found.');
      return DOCUMENTS[id];
    },
    async downloadFile({ id }) {
      return id === 3 ? null : { bytes: Buffer.from('Stored text.'), filename: 'money smart.txt' };
    },
  };
}

describe('source downloads', () => {
  let t;
  before(async () => (t = await startTestServer({ knowledge: fakeKnowledge() })));
  after(() => t.close());

  it('lets anyone, logged in or not, download a cited document', async () => {
    const res = await t.client().get('/api/sources/1/file');
    assert.equal(res.status, 200);
    assert.equal(res.body, 'Stored text.');
    assert.match(res.headers.get('content-type'), /^text\/plain/);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="document\.txt"; filename\*=UTF-8''money%20smart\.txt$/);
  });

  it('refuses a document that is switched off, as if it did not exist', async () => {
    const res = await t.client().get('/api/sources/2/file');
    assert.equal(res.status, 404);
    assert.match(res.body.error, /not available/);
  });

  it('answers 404 for a missing document or one with no stored file', async () => {
    for (const id of [3, 99]) {
      const res = await t.client().get(`/api/sources/${id}/file`);
      assert.equal(res.status, 404, `document ${id}`);
      assert.ok(res.body.error);
    }
  });

  it('rejects an invalid document ID', async () => {
    const res = await t.client().get('/api/sources/abc/file');
    assert.equal(res.status, 400);
  });
});
