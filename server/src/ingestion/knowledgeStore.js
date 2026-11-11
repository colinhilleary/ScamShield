// The knowledge base lives in Supabase (Postgres + the pgvector extension).
// This is the only file that talks to Supabase; the table, view and search function
// it uses are created by server/supabase/migrations/20261111000000_knowledge_base.sql.
//
// Needs two environment variables (put them in server/.env for local development):
//   SUPABASE_URL         https://<project-ref>.supabase.co
//   SUPABASE_SECRET_KEY  the project's secret key (or legacy service_role key). Server only:
//                        it bypasses row level security, so never send it to the browser.
import { createClient } from "@supabase/supabase-js";

const TABLE = "knowledge_chunks";
const SOURCES_VIEW = "knowledge_sources";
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
  const missingSchema = ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code);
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

/** One entry per source, newest first (shape used by the Add Knowledge page). */
export async function listSources() {
  const rows = check(
    await getClient().from(SOURCES_VIEW).select("*").order("ingested_at", { ascending: false }),
    "list the sources",
  );
  return rows.map((row) => ({
    sourceKey: row.source_key,
    source: row.source,
    sourceType: row.source_type,
    url: row.url ?? undefined,
    fileName: row.file_name ?? undefined,
    chunks: row.chunks,
    ingestedAt: row.ingested_at,
  }));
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
