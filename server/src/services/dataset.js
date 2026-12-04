// The dataset catalog: one row per document in the chatbot's dataset (a file or a web page), with its
// settings (title, category, notes, "included in answers"), its stored original, and its processing status.
// The rows live in Supabase (server/supabase/migrations/20261112000000_dataset_catalog.sql); the original
// files live in the private knowledge-files bucket. The passages built from a document are stored by
// ingestion/knowledgeStore.js and point back here through document_id.
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";

import { MAX_DOCUMENT_NOTES, MAX_FILE_BYTES, MAX_FILE_MB } from "../../../shared/datasetLimits.js";
import { DatasetError } from "../errors.js";
import { check, getClient, SupabaseError } from "../supabase/client.js";

export const FILES_BUCKET = "knowledge-files";
const TABLE = "scamshield_dataset_documents";
const PAGE_SIZE = 500;
const EDITABLE_FIELDS = ["title", "source_url", "category", "description", "enabled"];
const ACCEPTED_FIELDS = [...EDITABLE_FIELDS, "revision"];

/**
 * Check a document's editable settings and fill in defaults. `current` is the stored document, so an
 * edit that leaves a field out keeps its value. Throws a DatasetError (HTTP 400) with a message to show.
 */
export function validateMetadata(body, current = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DatasetError(400, "Provide document details.");
  if (Object.keys(body).some((key) => !ACCEPTED_FIELDS.includes(key))) {
    throw new DatasetError(400, "Only the title, web address, category, notes and the included switch can be edited.");
  }
  const metadata = { title: "", source_url: "", category: "", description: "", enabled: true, ...current, ...body };
  const result = {};
  for (const [field, limit] of [["title", 200], ["source_url", 2000], ["category", 80], ["description", MAX_DOCUMENT_NOTES]]) {
    if (typeof metadata[field] !== "string") throw new DatasetError(400, `${field} must be text.`);
    result[field] = metadata[field].trim();
    if (result[field].length > limit) throw new DatasetError(400, `${field} must contain at most ${limit} characters.`);
  }
  if (!result.title) throw new DatasetError(400, "A document title is required.");
  if (result.source_url) {
    let url;
    try {
      url = new URL(result.source_url);
    } catch {
      // Rejected below.
    }
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
      throw new DatasetError(400, "Use an http or https web address without a username or password.");
    }
  }
  if (typeof metadata.enabled !== "boolean") throw new DatasetError(400, "The included switch must be true or false.");
  result.enabled = metadata.enabled;
  return result;
}

/** An edit must carry the revision the editor last saw, so two people can't silently overwrite each other. */
export function checkRevision(revision, current) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new DatasetError(400, "Include the document revision.");
  if (revision !== current.revision) throw new DatasetError(409, "This document changed. Reload it before saving again.");
}

function validateFile({ filename, bytes }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new DatasetError(400, "Choose a file.");
  if (bytes.length > MAX_FILE_BYTES) throw new DatasetError(413, `Files must be ${MAX_FILE_MB} MB or smaller.`);
  if (typeof filename !== "string" || !filename.trim() || filename.length > 200 || /[\x00-\x1f\x7f/\\]/.test(filename)) {
    throw new DatasetError(400, "Use a file name of at most 200 characters without path separators.");
  }
}

const storagePath = (value) => value.split("/").map(encodeURIComponent).join("/");
const isNotFound = (error) => error && (Number(error.status ?? error.statusCode) === 404 || /not found/i.test(error.message ?? ""));

/**
 * @param {object} [options]
 * @param {() => import("@supabase/supabase-js").SupabaseClient} [options.db]  how to get the client; it is
 *   fetched on every call, so the service works as soon as the environment variables are set
 */
export function createDatasetService({ db = getClient } = {}) {
  const table = () => db().from(TABLE);
  const bucket = () => db().storage.from(FILES_BUCKET);

  /** The row a single-row query found, or a 404. */
  function found(row) {
    if (!row) throw new DatasetError(404, "Document not found.");
    return row;
  }

  async function get(id) {
    return found(check(await table().select("*").eq("id", id).maybeSingle(), "look up the document"));
  }

  async function getByKey(sourceKey) {
    return check(await table().select("*").eq("source_key", sourceKey).maybeSingle(), "look up the document");
  }

  const save = (id, revision, metadata) =>
    db().rpc("scamshield_save_dataset_source", { p_id: id, p_expected_revision: revision, p_metadata: metadata });

  async function create(body, { sourceType, sourceKey } = {}) {
    const metadata = { ...validateMetadata(body), ...(sourceType && { source_type: sourceType }), ...(sourceKey && { source_key: sourceKey }) };
    return check(await save(null, null, metadata), "save the document");
  }

  /** Save an edit to `current`, the stored row the caller already has. */
  async function saveEdit(current, body) {
    checkRevision(body.revision, current);
    return check(await save(current.id, body.revision, validateMetadata(body, current)), "save the document");
  }

  async function update(id, body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new DatasetError(400, "Provide document details.");
    return saveEdit(await get(id), body);
  }

  /** Every document, most recently changed first. */
  async function list() {
    const documents = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const page = check(
        await table().select("*").order("updated_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE_SIZE - 1),
        "list the documents",
      );
      documents.push(...page);
      if (page.length < PAGE_SIZE) return documents;
    }
  }

  async function removeStoredFile(objectPath) {
    const { error } = await bucket().remove([objectPath]);
    if (error && !isNotFound(error)) check({ error }, "remove the stored file");
  }

  return {
    get,
    getByKey,
    create,
    update,

    list,

    /**
     * Find the document for a source (a file name or web address), or create it. Details the caller
     * gives for an existing document (a new title, say) are applied; details it leaves out are kept.
     */
    async ensure({ sourceKey, sourceType, title, sourceUrl, category, description, enabled }) {
      const given = { title, source_url: sourceUrl, category, description, enabled };
      const existing = await getByKey(sourceKey);
      if (existing) {
        const changes = Object.fromEntries(Object.entries(given).filter(([field, value]) => value !== undefined && value !== existing[field]));
        return Object.keys(changes).length ? saveEdit(existing, { ...pickEditable(existing), ...changes, revision: existing.revision }) : existing;
      }
      try {
        return await create(
          { title, source_url: sourceUrl ?? "", category: category ?? "", description: description ?? "", enabled: enabled ?? true },
          { sourceType, sourceKey },
        );
      } catch (error) {
        if (error.cause?.code === "23505") return getByKey(sourceKey); // someone added the same source a moment ago
        throw error;
      }
    },

    /**
     * Store a file as the original of `document` (the row the caller already has, so it isn't read again) and
     * record it. If the document changed since the caller read it, the database refuses (409) and the file is
     * removed again.
     * @returns the updated document
     */
    async attachFile(document, { filename, bytes, contentType }) {
      validateFile({ filename, bytes });
      const { id, revision } = document;

      const objectPath = `${id}/${randomUUID()}${path.extname(filename).toLowerCase()}`;
      check(await bucket().upload(storagePath(objectPath), bytes, { contentType: contentType || "application/octet-stream", upsert: false }), "store the file");
      let updated;
      try {
        updated = check(
          await db().rpc("scamshield_attach_dataset_file", {
            p_id: id,
            p_expected_revision: revision,
            p_file: {
              storage_path: objectPath,
              original_filename: filename.trim(),
              file_size: bytes.length,
              sha256: createHash("sha256").update(bytes).digest("hex"),
            },
          }),
          "record the file",
        );
      } catch (error) {
        // A definite rejection means nothing refers to the new object. Don't delete after an ambiguous
        // network failure: the database may have committed.
        if ([400, 404, 409].includes(error.status)) await removeStoredFile(objectPath).catch(() => {});
        throw error;
      }
      if (document.storage_path) await removeStoredFile(document.storage_path).catch(() => {}); // the replaced original
      return updated;
    },

    /** @returns {Promise<{ bytes: Buffer, filename: string } | null>} null if no file was stored for `document` */
    async downloadFile(document) {
      if (!document.storage_path) return null;
      const { data, error } = await bucket().download(storagePath(document.storage_path));
      if (error) {
        if (isNotFound(error) && !/bucket not found/i.test(error.message ?? "")) return null;
        check({ error }, "read the stored file");
      }
      return { bytes: Buffer.from(await data.arrayBuffer()), filename: document.original_filename };
    },

    /** Record the outcome of processing a document into passages, without changing its revision. @returns the document */
    async setProcessing(id, { chunkCount, error }) {
      const patch = error === undefined
        ? { chunk_count: chunkCount, processed_at: new Date().toISOString(), process_error: null }
        : { process_error: String(error).slice(0, 1000) };
      return found(check(await table().update(patch).eq("id", id).select("*").maybeSingle(), "record the processing result"));
    },

    /** Remove a document: its stored file, and (by cascade) its passages. @returns the removed document */
    async remove(id) {
      const document = await get(id);
      if (document.storage_path) await removeStoredFile(document.storage_path);
      check(await table().delete().eq("id", id), "remove the document");
      return document;
    },

    /** Remove every document, their passages (by cascade) and every stored file. */
    async clear() {
      const documents = await list();
      const chunks = documents.reduce((total, document) => total + document.chunk_count, 0);
      check(await table().delete().not("id", "is", null), "clear the documents"); // Supabase rejects an unfiltered delete

      let files = 0;
      for (let round = 0; round < 1000; round++) {
        const objects = check(await bucket().list("", { limit: 1000 }), "list the stored files");
        // Folders (one per document) come back as entries with no id; list and remove what is inside them.
        const names = [];
        for (const entry of objects) {
          if (entry.id) {
            names.push(entry.name);
          } else {
            const inside = check(await bucket().list(entry.name, { limit: 1000 }), "list the stored files");
            names.push(...inside.filter((file) => file.id).map((file) => `${entry.name}/${file.name}`));
          }
        }
        if (!names.length) break;
        check(await bucket().remove(names), "remove the stored files");
        files += names.length;
      }
      return { documents: documents.length, chunks, files };
    },
  };
}

function pickEditable(document) {
  return Object.fromEntries(EDITABLE_FIELDS.map((field) => [field, document[field]]));
}

/**
 * For the start-up log: is the schema in place? Resolves to null if everything looks fine,
 * otherwise a sentence saying what to do. Never throws.
 */
export async function findSetupProblem(db = getClient, { timeoutMs = 10_000 } = {}) {
  const inspect = (async () => {
    try {
      const client = db();
      check(await client.from(TABLE).select("id, source_key, chunk_count").limit(1), "read the dataset catalog");
      check(await client.from("knowledge_chunks").select("document_id").limit(1), "read the knowledge base");
      return null;
    } catch (error) {
      return error instanceof SupabaseError ? error.message : `Could not check Supabase: ${error.message}`;
    }
  })();

  // A dead network shouldn't leave the start-up report waiting for the full request timeout.
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(`Supabase didn't answer within ${timeoutMs / 1000} seconds. Check SUPABASE_URL and your connection.`), timeoutMs);
  });
  return Promise.race([inspect, deadline]).finally(() => clearTimeout(timer));
}
