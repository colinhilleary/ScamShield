// Express routes so developers can add sources without editing code (Developer story 6).
//   POST /api/ingest/upload   multipart form, field "file" (+ optional "title")
//   POST /api/ingest/url      JSON body { "url": "...", "title": "optional" }
// Listing, reloading and removing sources live in knowledge.js.
import express from "express";
import multer from "multer"; // parses multipart/form-data (file uploads)

import { requireRole } from "../auth.js";
import { ROLES } from "../roles.js";
import { FileIngestor } from "../ingestion/FileIngestor.js";
import { addFile, addWebPage } from "../ingestion/knowledgeBase.js";
import { WebPageIngestor } from "../ingestion/WebPageIngestor.js";
import { BadRequest, knowledgeErrorHandler, MAX_FILE_MB } from "./knowledgeErrors.js";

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

  router.post("/upload", upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) throw new BadRequest('Attach a file in the "file" field.');
      const result = await addFile({
        buffer: req.file.buffer,
        fileName: req.file.originalname,
        title: req.body?.title?.trim(),
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/url", async (req, res, next) => {
    try {
      const { url, title } = req.body ?? {};
      if (typeof url !== "string" || !url.trim()) throw new BadRequest('Send JSON like { "url": "https://..." }.');

      try {
        WebPageIngestor.normalizeUrl(url.trim());
      } catch (err) {
        throw new BadRequest(err.message); // malformed or disallowed URL
      }
      const result = await addWebPage(url.trim(), { title: typeof title === "string" ? title.trim() : undefined });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.use(knowledgeErrorHandler);
  return router;
}
