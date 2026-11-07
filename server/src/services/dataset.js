import { MAX_DOCUMENT_CHARACTERS } from '../../../shared/datasetLimits.js';
const DOCUMENT_FIELDS = ['title', 'source_url', 'content', 'category', 'enabled'];
const STOP_WORDS = new Set(`a an and are as at be been but by can could did do does for from
  had has have how i if in into is it its me my of on or our should that the their them
  there these they this to us was we were what when where which who why will with would
  you your please tell about`.split(/\s+/));

export class DatasetError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function serialize(row) {
  return row ? { ...row, enabled: Boolean(row.enabled) } : null;
}

export function listDocuments(db) {
  return db.prepare(`SELECT id, title, source_url, category, enabled, revision,
    created_at, updated_at, length(content) AS content_length,
    (SELECT count(*) FROM knowledge_chunks c WHERE c.document_id = d.id) AS chunk_count
    FROM knowledge_documents d ORDER BY updated_at DESC, id DESC`).all().map(serialize);
}

export function getDocument(db, id) {
  const document = serialize(db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id));
  if (!document) throw new DatasetError(404, 'Document not found.');
  return document;
}

function validate(document) {
  const result = {};
  for (const [field, max, required] of [
    ['title', 200, true], ['content', MAX_DOCUMENT_CHARACTERS, true],
    ['source_url', 2000, false], ['category', 80, false],
  ]) {
    if (typeof document[field] !== 'string') throw new DatasetError(400, `${field} must be text.`);
    result[field] = document[field].trim();
    if (required && !result[field]) throw new DatasetError(400, `${field} is required.`);
    if (result[field].length > max) throw new DatasetError(400, `${field} must be ${max} characters or fewer.`);
  }
  if (result.source_url) {
    let url;
    try { url = new URL(result.source_url); } catch { /* Invalid URL below. */ }
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new DatasetError(400, 'Source URL must be an http or https URL without credentials.');
    }
  }
  if (typeof document.enabled !== 'boolean') throw new DatasetError(400, 'enabled must be true or false.');
  result.enabled = document.enabled;
  return result;
}

function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DatasetError(400, 'Provide a document object.');
  }
}

// Save document and search passages together: readers never see a half-indexed update.
function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function replaceChunks(db, document) {
  db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(document.id);
  if (!document.enabled) return;
  const words = document.content.split(/\s+/);
  const insert = db.prepare(`INSERT INTO knowledge_chunks
    (document_id, revision, position, title, category, content) VALUES (?, ?, ?, ?, ?, ?)`);
  // Overlap keeps sentences near a passage boundary searchable together.
  for (let start = 0, position = 0; start < words.length; start += 180, position++) {
    insert.run(document.id, document.revision, position, document.title, document.category,
      words.slice(start, start + 220).join(' '));
    if (start + 220 >= words.length) break;
  }
}

export function createDocument(db, body) {
  validateBody(body);
  const document = validate({ source_url: '', category: '', enabled: true, ...body });
  return transaction(db, () => {
    const result = db.prepare(`INSERT INTO knowledge_documents
      (title, source_url, content, category, enabled) VALUES (?, ?, ?, ?, ?)`)
      .run(document.title, document.source_url, document.content, document.category, Number(document.enabled));
    const saved = getDocument(db, Number(result.lastInsertRowid));
    replaceChunks(db, saved);
    return saved;
  });
}

export function updateDocument(db, id, body) {
  validateBody(body);
  if (!Number.isSafeInteger(body.revision) || body.revision < 1) {
    throw new DatasetError(400, 'Include the revision of the document you edited.');
  }
  if (!DOCUMENT_FIELDS.some((field) => Object.hasOwn(body, field))) {
    throw new DatasetError(400, 'Provide at least one document field to update.');
  }
  return transaction(db, () => {
    const current = getDocument(db, id);
    if (body.revision !== current.revision) {
      throw new DatasetError(409, 'This document changed since you opened it. Reload it before saving again.');
    }
    const document = validate({ ...current, ...body });
    db.prepare(`UPDATE knowledge_documents SET title = ?, source_url = ?, content = ?,
      category = ?, enabled = ?, revision = revision + 1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`)
      .run(document.title, document.source_url, document.content, document.category, Number(document.enabled), id);
    const saved = getDocument(db, id);
    replaceChunks(db, saved);
    return saved;
  });
}

export function retrievePassages(db, question) {
  // Quoted tokens keep user input out of FTS query syntax. OR permits natural-language queries.
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])]
    .filter((word) => word.length > 1 && word.length < 64 && !STOP_WORDS.has(word)).slice(0, 30);
  if (!words.length) return [];
  const query = words.map((word) => `"${word}"`).join(' OR ');
  return db.prepare(`SELECT c.rowid AS chunk_id, d.id AS document_id, d.title, d.source_url,
      d.revision, d.updated_at, c.content
    FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id
    WHERE knowledge_chunks MATCH ? AND d.enabled = 1 AND c.revision = d.revision
    ORDER BY bm25(knowledge_chunks, 0, 0, 0, 3, 2, 1), c.rowid LIMIT 5`).all(query);
}
