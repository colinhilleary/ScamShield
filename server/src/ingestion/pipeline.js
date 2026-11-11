// Shared pipeline: clean -> chunk -> store. Works with ANY Ingestor.
import crypto from "node:crypto";       // built in: stable chunk IDs
import { ChromaClient } from "chromadb"; // vector store client; embeddings come from @chroma-core/default-embed

const CHUNK_SIZE = 800;   // characters per chunk (roughly 120-150 words)
const OVERLAP = 100;      // shared characters between neighbouring chunks
const BATCH_SIZE = 500;   // Chroma limits how many items one call can add
export const COLLECTION_NAME = "scam_knowledge";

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

export async function getCollection() {
  const client = new ChromaClient({
    host: process.env.CHROMA_HOST || "localhost",
    port: Number(process.env.CHROMA_PORT) || 8000,
  });
  return client.getOrCreateCollection({ name: COLLECTION_NAME });
}

/**
 * Run any ingestion method through the same pipeline.
 * @param {import("./Ingestor.js").Ingestor} ingestor
 * @returns {Promise<{ source: string, sourceKey: string, chunks: number }>}
 */
export async function ingest(ingestor) {
  const documents = await ingestor.load();
  if (documents.length === 0) {
    throw new Error("No text could be extracted from this source");
  }

  const ingestedAt = new Date().toISOString();
  const ids = [], texts = [], metadatas = [];
  for (const doc of documents) {
    chunk(clean(doc.text)).forEach((piece, i) => {
      ids.push(makeId(doc, i));
      texts.push(piece);
      metadatas.push({ ...doc.metadata, source: doc.source, chunk: i, ingestedAt });
    });
  }

  const collection = await getCollection();

  // Remove this source's old chunks first, so an updated page or file
  // doesn't leave stale chunks behind
  await collection.delete({ where: { sourceKey: ingestor.sourceKey } });

  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    const end = start + BATCH_SIZE;
    await collection.upsert({
      ids: ids.slice(start, end),
      documents: texts.slice(start, end),
      metadatas: metadatas.slice(start, end),
    });
  }

  return { source: documents[0].source, sourceKey: ingestor.sourceKey, chunks: ids.length };
}

/**
 * Summarise what is in the knowledge base: one entry per source, newest first.
 * @returns {Promise<Array<{ sourceKey: string, source: string, sourceType: string,
 *   url?: string, fileName?: string, chunks: number, ingestedAt?: string }>>}
 */
export async function listSources() {
  const collection = await getCollection();
  const { metadatas } = await collection.get({ include: ["metadatas"] });

  const sources = new Map();
  for (const md of metadatas) {
    if (!md?.sourceKey) continue;
    const entry = sources.get(md.sourceKey) ?? {
      sourceKey: md.sourceKey,
      source: md.source,
      sourceType: md.sourceType,
      url: md.url,
      fileName: md.fileName,
      ingestedAt: md.ingestedAt ?? md.scrapedAt, // older chunks predate ingestedAt
      chunks: 0,
    };
    entry.chunks++;
    sources.set(md.sourceKey, entry);
  }
  return [...sources.values()].sort((a, b) => (b.ingestedAt ?? "").localeCompare(a.ingestedAt ?? ""));
}