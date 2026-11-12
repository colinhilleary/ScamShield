import { createHash, randomUUID } from 'node:crypto';

import { DatasetError } from '../errors.js';
import { createSupabaseClient } from './supabase.js';
import { MAX_DOCUMENT_NOTES, MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

export const DATASET_BUCKET = 'scamshield-dataset-pdfs';
const FIELDS = ['title', 'source_url', 'category', 'description', 'enabled'];

function validate(body, current = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DatasetError(400, 'Provide document metadata.');
  if (Object.keys(body).some((key) => ![...FIELDS, 'revision'].includes(key))) {
    throw new DatasetError(400, 'Only title, source URL, category, notes and dataset inclusion can be edited here.');
  }
  const metadata = { title: '', source_url: '', category: '', description: '', enabled: true, ...current, ...body };
  const result = {};
  for (const [field, limit] of [['title', 200], ['source_url', 2000], ['category', 80], ['description', MAX_DOCUMENT_NOTES]]) {
    if (typeof metadata[field] !== 'string') throw new DatasetError(400, `${field} must be text.`);
    result[field] = metadata[field].trim();
    if (result[field].length > limit) throw new DatasetError(400, `${field} must contain at most ${limit} characters.`);
  }
  if (!result.title) throw new DatasetError(400, 'A document title is required.');
  if (result.source_url) {
    let url;
    try { url = new URL(result.source_url); } catch { /* Invalid below. */ }
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new DatasetError(400, 'Use an http or https source URL without credentials.');
    }
  }
  if (typeof metadata.enabled !== 'boolean') throw new DatasetError(400, 'Dataset inclusion must be true or false.');
  result.enabled = metadata.enabled;
  return result;
}

function checkRevision(revision, current) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new DatasetError(400, 'Include the document revision.');
  if (revision !== current.revision) throw new DatasetError(409, 'This document changed. Reload it before saving again.');
}

/** Manage source metadata and original PDF files only. Processing is a separate integration. */
export function createDatasetService({ url, key, fetchImpl } = {}) {
  if (!url || !key) {
    const unavailable = async () => { throw new DatasetError(503, 'Set SUPABASE_URL and SUPABASE_SECRET_KEY on the server to manage the dataset.'); };
    return { backend: 'unconfigured', list: unavailable, get: unavailable, create: unavailable,
      update: unavailable, uploadPdf: unavailable, downloadPdf: unavailable, ensureBucket: unavailable };
  }
  const request = createSupabaseClient({ url, key, fetchImpl });
  const rest = (name) => `rest/v1/${name}`;
  const storagePath = (value) => value.split('/').map(encodeURIComponent).join('/');

  async function get(id) {
    const rows = await request(rest(`scamshield_dataset_documents?select=*&id=eq.${id}`));
    if (!rows.length) throw new DatasetError(404, 'Document not found.');
    return rows[0];
  }

  async function ensureBucket() {
    let bucket = await request(`storage/v1/bucket/${DATASET_BUCKET}`, { allowMissing: true });
    if (!bucket) {
      try {
        await request('storage/v1/bucket', { method: 'POST', body: {
          id: DATASET_BUCKET, name: DATASET_BUCKET, public: false,
          file_size_limit: MAX_PDF_UPLOAD_BYTES, allowed_mime_types: ['application/pdf'],
        } });
      } catch (error) {
        // Another upload may have created the bucket concurrently.
        bucket = await request(`storage/v1/bucket/${DATASET_BUCKET}`, { allowMissing: true });
        if (!bucket) throw error;
      }
      bucket = await request(`storage/v1/bucket/${DATASET_BUCKET}`);
    }
    if (bucket.public !== false) throw new DatasetError(503, 'The dataset PDF bucket must be private before files can be uploaded.');
  }

  return {
    backend: 'supabase', get, ensureBucket,
    async list() {
      const documents = [];
      for (let offset = 0; ; offset += 500) {
        const page = await request(rest(`scamshield_dataset_documents?select=*&order=updated_at.desc,id.desc&limit=500&offset=${offset}`));
        documents.push(...page);
        if (page.length < 500) return documents;
      }
    },
    async create(body) {
      return request(rest('rpc/scamshield_save_dataset_source'), { method: 'POST', body: {
        p_id: null, p_expected_revision: null, p_metadata: validate(body),
      } });
    },
    async update(id, body) {
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DatasetError(400, 'Provide document metadata.');
      const current = await get(id);
      checkRevision(body.revision, current);
      return request(rest('rpc/scamshield_save_dataset_source'), { method: 'POST', body: {
        p_id: id, p_expected_revision: body.revision, p_metadata: validate(body, current),
      } });
    },
    async uploadPdf(id, { revision, filename, bytes }) {
      if (!Buffer.isBuffer(bytes) || !bytes.length) throw new DatasetError(400, 'Choose a PDF file.');
      if (bytes.length > MAX_PDF_UPLOAD_BYTES) throw new DatasetError(413, 'PDF files must be 10 MB or smaller.');
      if (!bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new DatasetError(415, 'This file does not have a PDF header.');
      // A header check validates the upload type; it does not parse PDF contents.
      if (typeof filename !== 'string' || !filename.trim() || filename.length > 200 || /[\x00-\x1f\x7f/\\]/.test(filename)) {
        throw new DatasetError(400, 'Use a PDF filename of at most 200 characters without path separators.');
      }
      const current = await get(id);
      checkRevision(revision, current);
      await ensureBucket();
      const objectPath = `${id}/${randomUUID()}.pdf`;
      await request(`storage/v1/object/${DATASET_BUCKET}/${storagePath(objectPath)}`, { method: 'POST', body: bytes, pdf: true });
      try {
        return await request(rest('rpc/scamshield_attach_dataset_pdf'), { method: 'POST', body: {
          p_id: id, p_expected_revision: revision, p_file: {
            storage_path: objectPath, original_filename: filename.trim(), file_size: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          },
        } });
      } catch (error) {
        // A definite rejected transaction cannot reference this new object. Do
        // not delete after an ambiguous network failure: the commit may have succeeded.
        if ([400, 404, 409].includes(error.status)) {
          await request(`storage/v1/object/${DATASET_BUCKET}`, { method: 'DELETE', body: { prefixes: [objectPath] } }).catch(() => {});
        }
        throw error;
      }
    },
    async downloadPdf(id) {
      const document = await get(id);
      if (!document.storage_path) throw new DatasetError(404, 'No PDF has been uploaded for this document.');
      const bytes = await request(`storage/v1/object/authenticated/${DATASET_BUCKET}/${storagePath(document.storage_path)}`, { download: true });
      return { bytes, filename: document.original_filename };
    },
  };
}
