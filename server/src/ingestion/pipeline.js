// Shared pipeline: load -> preprocess -> chunk -> embed -> store. Works with ANY Ingestor.
import crypto from "node:crypto"; // built in: stable chunk IDs

import { embed as defaultEmbed } from "./embedder.js";
import * as supabaseStore from "./knowledgeStore.js";
import { preprocessDocuments, selectPassages } from "./preprocess.js";

const CHUNK_SIZE = 800;   // characters per chunk (roughly 120-150 words)
const OVERLAP = 100;      // shared characters between neighbouring chunks

export function clean(text) {
  return text
    .replace(/-\n(\w)/g, "$1")   // re-join words hyphenated across lines
    .replace(/[ \t]+/g, " ")     // collapse runs of spaces/tabs
    .replace(/\n{3,}/g, "\n\n")  // keep paragraph breaks, drop extra blank lines
    .trim();
}

/**
 * Where the next chunk starts: inside the last OVERLAP characters of this one, at the first sentence or
 * line start if there is one, otherwise at the first word start, so no passage begins halfway through a word.
 */
function overlapStart(text, from, end) {
  const window = text.slice(from, end);
  const sentence = window.search(/[.!?]["'”’)]*\s+\S|\n\s*\S/);
  const at = sentence === -1 ? window.search(/\s\S/) : sentence + window.slice(sentence).search(/\s\S/);
  return at < 0 ? from : from + at + 1;
}

export function chunk(text) {
  if (text.length <= CHUNK_SIZE) return [text];
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + CHUNK_SIZE, text.length);
    // Prefer to end at a sentence or paragraph boundary rather than mid-word
    if (end < text.length) {
      const boundary = Math.max(text.lastIndexOf(". ", end), text.lastIndexOf("\n", end));
      if (boundary > start + CHUNK_SIZE / 2) end = boundary + 1;
    }
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = overlapStart(text, end - OVERLAP, end);
  }
  return chunks.filter(Boolean);
}

// Based on the source, page and position only, so re-ingesting gives the same IDs
function makeId(doc, chunkIndex) {
  const key = `${doc.metadata.sourceKey}|${doc.metadata.page ?? 0}|${chunkIndex}`;
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/**
 * Read a source and turn it into cleaned passages, without embedding or storing anything: the first half
 * of ingest(), and exactly what the cleaning preview shows.
 *
 * @param {import("./Ingestor.js").Ingestor} ingestor
 * @returns {Promise<{ source: string, loaded: import("./Ingestor.js").RawDocument[],
 *   documents: import("./Ingestor.js").RawDocument[], rows: object[], report: object, ingestedAt: string }>}
 *   `loaded` is the text as read, `documents` the cleaned text, `rows` the passages (no embeddings yet)
 */
/** Nothing readable came out of the source (an image-only PDF, say). */
export class NoTextError extends Error {
  constructor() {
    super("No text could be extracted from this source");
  }
}

export async function prepare(ingestor) {
  const loaded = await ingestor.load();
  if (loaded.length === 0) throw new NoTextError();
  const { documents, report } = preprocessDocuments(loaded);

  const pieces = [];
  for (const doc of documents) {
    for (const content of chunk(clean(doc.text))) pieces.push({ doc, content });
  }
  const passages = selectPassages(pieces, report);
  if (passages.length === 0) throw new NoTextError();

  // Number the kept passages of each page in order, so the ids stay stable from one ingestion to the next.
  const ingestedAt = new Date().toISOString();
  const perPage = new Map();
  const rows = passages.map(({ doc, content }) => {
    const i = perPage.get(doc) ?? 0;
    perPage.set(doc, i + 1);
    // sourceKey and sourceType get their own columns; everything else (page, url, ...) is metadata
    const { sourceKey, sourceType, ...metadata } = doc.metadata;
    return {
      id: makeId(doc, i),
      source_key: sourceKey,
      source: doc.source,
      source_type: sourceType,
      content,
      metadata: { ...metadata, chunk: i },
      ingested_at: ingestedAt,
    };
  });

  return { source: (documents[0] ?? loaded[0]).source, loaded, documents, rows, report, ingestedAt };
}

/**
 * Run any ingestion method through the same pipeline.
 * `embed` and `store` can be swapped out in tests.
 *
 * Every stored chunk belongs to a catalog document. Pass its id as `documentId`, or pass a function that
 * returns (or resolves to) the id. A function is called with { source, sourceKey } only after the source
 * has been read and embedded, so a source that can't be read leaves no catalog document behind.
 *
 * @param {import("./Ingestor.js").Ingestor} ingestor
 * @param {object} [options]
 * @param {number | ((info: { source: string, sourceKey: string }) => number | Promise<number>)} [options.documentId]
 * @returns {Promise<{ source: string, sourceKey: string, chunks: number, documentId: number, cleaning: object }>}
 *   `cleaning` is the report of what preprocessing changed (see preprocess.js)
 */
export async function ingest(ingestor, { embed = defaultEmbed, store = supabaseStore, documentId } = {}) {
  store.assertConfigured?.(); // fail fast, before scraping and embedding
  const { source, rows, report, ingestedAt } = await prepare(ingestor);

  const embeddings = await embed(rows.map((row) => row.content));
  rows.forEach((row, i) => (row.embedding = embeddings[i]));

  const owner = typeof documentId === "function"
    ? await documentId({ source, sourceKey: ingestor.sourceKey })
    : documentId;
  rows.forEach((row) => (row.document_id = owner));

  await store.replaceSource(owner, rows, ingestedAt);
  return { source, sourceKey: ingestor.sourceKey, chunks: rows.length, documentId: owner, cleaning: report };
}
