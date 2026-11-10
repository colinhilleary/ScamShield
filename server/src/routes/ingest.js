// Express routes so developers can add sources without editing code.
//   POST /api/ingest/upload  multipart form, field "file" (+ optional "title")
//   POST /api/ingest/url     JSON body { "url": "...", "title": "optional" }
import express from "express";
import multer from "multer"; // parses multipart/form-data (file uploads)

import { FileIngestor } from "../ingestion/FileIngestor.js";
import { WebPageIngestor } from "../ingestion/WebPageIngestor.js";
import { ingest } from "../ingestion/pipeline.js";

const MAX_FILE_MB = 25;

// memoryStorage keeps the upload as a Buffer in req.file.buffer; nothing is written to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (FileIngestor.isSupported(file.originalname)) return cb(null, true);
    cb(new BadRequest("Only .pdf, .txt and .md files are supported"));
  },
});

class BadRequest extends Error {}

const router = express.Router();

// TODO: put these behind your team's developer/admin auth before deploying

router.post("/upload", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw new BadRequest('Attach a file in the "file" field');
    const ingestor = new FileIngestor({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      title: req.body.title,
    });
    res.status(201).json(await ingest(ingestor));
  } catch (err) {
    next(err);
  }
});

router.post("/url", express.json(), async (req, res, next) => {
  try {
    const { url, title } = req.body ?? {};
    if (!url) throw new BadRequest('Send JSON like { "url": "https://..." }');

    let ingestor;
    try {
      ingestor = new WebPageIngestor(url, { title });
    } catch (err) {
      throw new BadRequest(err.message); // malformed or disallowed URL
    }
    res.status(201).json(await ingest(ingestor));
  } catch (err) {
    next(err);
  }
});

// Turn known problems into 400s and everything else into 502/500
router.use((err, req, res, next) => {
  if (err instanceof BadRequest || err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  if (/fetch|status|HTML/i.test(err.message) || err.name === "TimeoutError") {
    return res.status(502).json({ error: `Could not scrape that page: ${err.message}` });
  }
  console.error(err);
  res.status(500).json({ error: err.message });
});

export default router;