// Shared pipeline: load -> clean -> chunk -> embed -> store. Works with ANY Ingestor.
import crypto from "node:crypto"; // built in: stable chunk IDs

import { embed as defaultEmbed } from "./embedder.js";
import * as supabaseStore from "./knowledgeStore.js";

const CHUNK_SIZE = 800;   // characters per chunk (roughly 120-150 words)
const OVERLAP = 100;      // shared characters between neighbouring chunks

export function clean(text) {
  return text
    .replace(/-\n(\w)/g, "$1")   // re-join words hyphenated across lines
    .replace(/[ \t]+/g, " ")     // collapse runs of spaces/tabs
    .replace(/\n{3,}/g, "\n\n")  // keep paragraph breaks, drop extra blank lines
    .trim();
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
    start = end - OVERLAP;
  }
  return chunks.filter(Boolean);
}

// Based on the source, page and position only, so re-ingesting gives the same IDs
function makeId(doc, chunkIndex) {
  const key = `${doc.metadata.sourceKey}|${doc.metadata.page ?? 0}|${chunkIndex}`;
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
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
 * @returns {Promise<{ source: string, sourceKey: string, chunks: number, documentId: number }>}
 */
export async function ingest(ingestor, { embed = defaultEmbed, store = supabaseStore, documentId } = {}) {
  store.assertConfigured?.(); // fail fast, before scraping and embedding
  const documents = await ingestor.load();
  if (documents.length === 0) {
    throw new Error("No text could be extracted from this source");
  }

  const ingestedAt = new Date().toISOString();
  const rows = [];
  for (const doc of documents) {
    // sourceKey and sourceType get their own columns; everything else (page, url, ...) is metadata
    const { sourceKey, sourceType, ...metadata } = doc.metadata;
    chunk(clean(doc.text)).forEach((content, i) => {
      rows.push({
        id: makeId(doc, i),
        source_key: sourceKey,
        source: doc.source,
        source_type: sourceType,
        content,
        metadata: { ...metadata, chunk: i },
        ingested_at: ingestedAt,
      });
    });
  }

  const embeddings = await embed(rows.map((row) => row.content));
  rows.forEach((row, i) => (row.embedding = embeddings[i]));

  const owner = typeof documentId === "function"
    ? await documentId({ source: documents[0].source, sourceKey: ingestor.sourceKey })
    : documentId;
  rows.forEach((row) => (row.document_id = owner));

  await store.replaceSource(owner, rows, ingestedAt);
  return { source: documents[0].source, sourceKey: ingestor.sourceKey, chunks: rows.length, documentId: owner };
}
