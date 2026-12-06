// Error handling for the documents routes. These routes are staff-only, so the messages include useful details.
import multer from "multer";

import { MAX_FILE_MB } from "../../../shared/datasetLimits.js";
import { DatasetError } from "../errors.js";
import { EmbeddingError } from "../ingestion/embedder.js";
import { ReloadError } from "../ingestion/knowledgeBase.js";
import { NoTextError } from "../ingestion/pipeline.js";
import { UnreadableSourceError } from "../ingestion/preprocess.js";
import { PageFetchError } from "../ingestion/WebPageIngestor.js";
import { SupabaseError } from "../supabase/client.js";

/** Something wrong with the request itself; the message is shown to the user. */
export class BadRequest extends Error {}

// eslint-disable-next-line no-unused-vars
export function documentErrorHandler(err, _req, res, _next) {
  if (err instanceof BadRequest || err instanceof ReloadError) return res.status(400).json({ error: err.message });
  if (err instanceof DatasetError) return res.status(err.status).json({ error: err.message });
  // e.g. a website that answered with a bot check instead of the article (story 7)
  if (err instanceof UnreadableSourceError) return res.status(422).json({ error: err.message });
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE" ? `Files must be ${MAX_FILE_MB} MB or smaller.` : err.message;
    return res.status(400).json({ error: message });
  }
  // Supabase or the embedding model isn't available: "not configured", "run the migrations", "unreachable"...
  if (err instanceof SupabaseError || err instanceof EmbeddingError) {
    const status = err.status ?? 503;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: err.message });
  }
  if (err instanceof NoTextError) {
    return res.status(422).json({ error: "No text could be found in that source. Scanned (image-only) PDFs aren't supported." });
  }
  // fetch() itself fails with "fetch failed" (no connection) or a TimeoutError.
  if (err instanceof PageFetchError || err.name === "TimeoutError" || err.message === "fetch failed") {
    return res.status(502).json({ error: `Could not read that page: ${err.message}` });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong with the dataset." });
}
