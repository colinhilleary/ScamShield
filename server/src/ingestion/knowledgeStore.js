// The knowledge base lives in Supabase (Postgres + the pgvector extension).
// This is the only file that talks to Supabase; the table, view and search function
// it uses are created by server/supabase/migrations/20261111000000_knowledge_base.sql.
//
// Needs two environment variables (put them in the repo-root .env for local development):
//   SUPABASE_URL         https://<project-ref>.supabase.co
//   SUPABASE_SECRET_KEY  the project's secret key (or legacy service_role key). Server only:
//                        it bypasses row level security, so never send it to the browser.
import crypto from "node:crypto";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";

const TABLE = "knowledge_chunks";
const SOURCES_VIEW = "knowledge_sources";
const FILES_BUCKET = "knowledge-files"; // private Storage bucket holding uploaded originals, for reloads
const BATCH_SIZE = 100; // rows per request; each row carries a 384-number embedding

/** Supabase isn't configured, isn't reachable, or rejected a request. */
export class KnowledgeStoreError extends Error {}

let client;

function getClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new KnowledgeStoreError(
      "Supabase isn't configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY (see the README).",
    );
  }
  client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Throws KnowledgeStoreError if Supabase isn't configured, before any slow work is done. */
export function assertConfigured() {
  getClient();
}

// supabase-js returns { data, error } instead of throwing; turn errors into exceptions
function check({ data, error }, action) {
  if (!error) return data;
  const missingSchema =
    ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code) || /bucket not found/i.test(error.message);
  const hint = missingSchema ? " Run the SQL in server/supabase/migrations on your Supabase project first." : "";
  throw new KnowledgeStoreError(`Supabase couldn't ${action}: ${error.message}.${hint}`, { cause: error });
}

/**
 * Store a source's chunks, replacing whatever was stored for it before.
 * New rows are written first and old ones removed afterwards, so a failure
 * part-way never leaves the source missing from the knowledge base.
 *
 * @param {string} sourceKey
 * @param {Array<object>} rows  knowledge_chunks rows, all with the same ingested_at
 * @param {string} ingestedAt   ISO timestamp of this ingestion run
 */
export async function replaceSource(sourceKey, rows, ingestedAt) {
  const db = getClient();
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    check(await db.from(TABLE).upsert(rows.slice(start, start + BATCH_SIZE)), "save the chunks");
  }
  // Chunks from an earlier version of this source that this run didn't overwrite
  check(
    await db.from(TABLE).delete().eq("source_key", sourceKey).lt("ingested_at", ingestedAt),
    "remove the old chunks",
  );
}

const toSource = (row) => ({
  sourceKey: row.source_key,
  source: row.source,
  sourceType: row.source_type,
  url: row.url ?? undefined,
  fileName: row.file_name ?? undefined,
  chunks: row.chunks,
  ingestedAt: row.ingested_at,
});

/** One entry per source, newest first (shape used by the knowledge base pages). */
export async function listSources() {
  const rows = check(
    await getClient().from(SOURCES_VIEW).select("*").order("ingested_at", { ascending: false }),
    "list the sources",
  );
  return rows.map(toSource);
}

/** A single source, or null if it isn't in the knowledge base. */
export async function getSource(sourceKey) {
  const row = check(
    await getClient().from(SOURCES_VIEW).select("*").eq("source_key", sourceKey).maybeSingle(),
    "look up the source",
  );
  return row ? toSource(row) : null;
}

// Storage object names are derived from the source key, so re-uploading a file replaces its original
function filePath(sourceKey) {
  const hash = crypto.createHash("sha256").update(sourceKey).digest("hex").slice(0, 32);
  return `${hash}${path.extname(sourceKey).toLowerCase()}`;
}

/** Keep an uploaded file's original bytes so the source can be reloaded later. */
export async function saveOriginalFile(sourceKey, buffer, contentType = "application/octet-stream") {
  check(
    await getClient().storage.from(FILES_BUCKET).upload(filePath(sourceKey), buffer, { upsert: true, contentType }),
    "save the original file",
  );
}

/** The original bytes of an uploaded file, or null if none were saved. */
export async function loadOriginalFile(sourceKey) {
  const { data, error } = await getClient().storage.from(FILES_BUCKET).download(filePath(sourceKey));
  if (error && (error.status === 404 || error.statusCode === "404" || /not found/i.test(error.message))) {
    if (/bucket not found/i.test(error.message)) check({ error }, "load the original file");
    return null;
  }
  check({ error }, "load the original file");
  return Buffer.from(await data.arrayBuffer());
}

/**
 * Remove one source: its chunks and its saved original file (if any).
 * @returns {Promise<number>} chunks removed
 */
export async function removeSource(sourceKey) {
  const db = getClient();
  const result = await db.from(TABLE).delete({ count: "exact" }).eq("source_key", sourceKey);
  check(result, "remove the source");
  check(await db.storage.from(FILES_BUCKET).remove([filePath(sourceKey)]), "remove the original file");
  return result.count ?? 0;
}

/**
 * Empty the knowledge base: every chunk and every saved original file.
 * @returns {Promise<{ chunks: number, files: number }>}
 */
export async function clearAll() {
  const db = getClient();
  // Supabase rejects DELETE without a filter, so use one that matches every row
  const result = await db.from(TABLE).delete({ count: "exact" }).not("id", "is", null);
  check(result, "clear the knowledge base");

  let files = 0;
  for (let round = 0; round < 1000; round++) {
    const objects = check(await db.storage.from(FILES_BUCKET).list("", { limit: 1000 }), "list the saved files");
    if (!objects.length) break;
    check(await db.storage.from(FILES_BUCKET).remove(objects.map((o) => o.name)), "remove the saved files");
    files += objects.length;
  }
  return { chunks: result.count ?? 0, files };
}

/**
 * The chunks most similar to a question, for the chatbot (RAG retrieval).
 * Embed the question with embed() from embedder.js first.
 *
 * @param {number[]} queryEmbedding
 * @param {number} [count]
 * @returns {Promise<Array<{ id: string, source: string, source_key: string, content: string,
 *   metadata: object, similarity: number }>>}
 */
export async function searchChunks(queryEmbedding, count = 5) {
  return check(
    await getClient().rpc("match_knowledge_chunks", { query_embedding: queryEmbedding, match_count: count }),
    "search the knowledge base",
  );
}
