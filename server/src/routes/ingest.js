// Express routes so developers can add sources without editing code (Developer story 6).
//   GET  /api/ingest/sources  what is in the knowledge base, one entry per source
//   POST /api/ingest/upload   multipart form, field "file" (+ optional "title")
//   POST /api/ingest/url      JSON body { "url": "...", "title": "optional" }
import express from "express";
import multer from "multer"; // parses multipart/form-data (file uploads)

import { requireRole } from "../auth.js";
import { ROLES } from "../roles.js";
import { EmbeddingError } from "../ingestion/embedder.js";
import { FileIngestor } from "../ingestion/FileIngestor.js";
import { KnowledgeStoreError } from "../ingestion/knowledgeStore.js";
import { WebPageIngestor } from "../ingestion/WebPageIngestor.js";
import { ingest, listSources } from "../ingestion/pipeline.js";

export const MAX_FILE_MB = 25;

class BadRequest extends Error {}

// memoryStorage keeps the upload as a Buffer in req.file.buffer; nothing is written to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (FileIngestor.isSupported(file.originalname)) return cb(null, true);
    cb(new BadRequest("Only .pdf, .txt and .md files are supported."));
  },
});

export function ingestRoutes() {
  const router = express.Router();
  router.use(requireRole(ROLES.DEVELOPER));

  router.get("/sources", async (_req, res, next) => {
    try {
      res.json({ sources: await listSources() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/upload", upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) throw new BadRequest('Attach a file in the "file" field.');
      const ingestor = new FileIngestor({
        buffer: req.file.buffer,
        fileName: req.file.originalname,
        title: req.body?.title?.trim(),
      });
      res.status(201).json(await ingest(ingestor));
    } catch (err) {
      next(err);
    }
  });

  router.post("/url", async (req, res, next) => {
    try {
      const { url, title } = req.body ?? {};
      if (typeof url !== "string" || !url.trim()) throw new BadRequest('Send JSON like { "url": "https://..." }.');

      let ingestor;
      try {
        ingestor = new WebPageIngestor(url.trim(), { title: typeof title === "string" ? title.trim() : undefined });
      } catch (err) {
        throw new BadRequest(err.message); // malformed or disallowed URL
      }
      res.status(201).json(await ingest(ingestor));
    } catch (err) {
      next(err);
    }
  });

  // Turn known problems into clear 4xx/5xx responses
  // eslint-disable-next-line no-unused-vars
  router.use((err, _req, res, _next) => {
    if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
    if (err instanceof multer.MulterError) {
      const message = err.code === "LIMIT_FILE_SIZE" ? `Files must be ${MAX_FILE_MB} MB or smaller.` : err.message;
      return res.status(400).json({ error: message });
    }
    // Developer-only routes, so the details help: e.g. "not configured" or "run the migration"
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
    res.status(500).json({ error: "Something went wrong while adding that source." });
  });

  return router;
}
