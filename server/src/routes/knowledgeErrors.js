// Shared error handling for the knowledge-base routes (ingest.js and knowledge.js).
// These routes are staff-only, so the messages include useful details.
import multer from "multer";

import { EmbeddingError } from "../ingestion/embedder.js";
import { ReloadError, SourceNotFoundError } from "../ingestion/knowledgeBase.js";
import { KnowledgeStoreError } from "../ingestion/knowledgeStore.js";

export const MAX_FILE_MB = 25;

/** Something wrong with the request itself; the message is shown to the user. */
export class BadRequest extends Error {}

// eslint-disable-next-line no-unused-vars
export function knowledgeErrorHandler(err, _req, res, _next) {
  if (err instanceof BadRequest || err instanceof ReloadError) return res.status(400).json({ error: err.message });
  if (err instanceof SourceNotFoundError) return res.status(404).json({ error: err.message });
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE" ? `Files must be ${MAX_FILE_MB} MB or smaller.` : err.message;
    return res.status(400).json({ error: message });
  }
  // e.g. "not configured" or "run the migration"
  if (err instanceof KnowledgeStoreError || err instanceof EmbeddingError) {
    console.error(err);
    return res.status(503).json({ error: err.message });
  }
  if (err.message === "No text could be extracted from this source") {
    return res.status(422).json({ error: "No text could be found in that source. Scanned (image-only) PDFs aren't supported." });
  }
  if (/^(Fetching|Expected an HTML)/.test(err.message) || err.name === "TimeoutError" || err.message === "fetch failed") {
    return res.status(502).json({ error: `Could not read that page: ${err.message}` });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong with the knowledge base." });
}
