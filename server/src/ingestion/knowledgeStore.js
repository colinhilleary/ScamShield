// The knowledge base's passages ("chunks") in Supabase (Postgres + the pgvector extension).
// Each chunk belongs to a document in the dataset catalog (services/dataset.js) through document_id; the
// table and the search function are created by server/supabase/migrations. The client, its timeout and its
// error messages are shared with the catalog: see ../supabase/client.js.
import { assertConfigured, check, getClient } from "../supabase/client.js";

export { assertConfigured };

const TABLE = "knowledge_chunks";
const BATCH_SIZE = 100; // rows per request; each row carries a 384-number embedding

/**
 * Store a document's chunks, replacing whatever was stored for it before.
 * New rows are written first and old ones removed afterwards, so a failure
 * part-way never leaves the document missing from the knowledge base.
 *
 * @param {number} documentId   the catalog document these chunks belong to
 * @param {Array<object>} rows  knowledge_chunks rows, all with the same ingested_at and document_id
 * @param {string} ingestedAt   ISO timestamp of this ingestion run
 */
export async function replaceSource(documentId, rows, ingestedAt) {
  const db = getClient();
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    check(await db.from(TABLE).upsert(rows.slice(start, start + BATCH_SIZE)), "save the chunks");
  }
  // Chunks from an earlier version of this document that this run didn't overwrite
  check(
    await db.from(TABLE).delete().eq("document_id", documentId).lt("ingested_at", ingestedAt),
    "remove the old chunks",
  );
}

/**
 * The chunks most similar to a question, for the chatbot (RAG retrieval). Only chunks of documents that
 * are switched on in the catalog are searched, and each row carries the catalog's title and web address.
 * Embed the question with embed() from embedder.js first.
 *
 * @param {number[]} queryEmbedding
 * @param {number} [count]
 * @returns {Promise<Array<{ id: string, document_id: number, source: string, source_key: string,
 *   source_url: string, content: string, metadata: object, similarity: number }>>}
 */
export async function searchChunks(queryEmbedding, count = 5) {
  return check(
    await getClient().rpc("match_knowledge_chunks", { query_embedding: queryEmbedding, match_count: count }),
    "search the knowledge base",
  );
}
