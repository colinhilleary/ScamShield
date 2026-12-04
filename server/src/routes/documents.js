// The dataset documents API: what the chatbot knows, one document (a file or a web page) at a time.
// Open to Developers and Administrators; clearing everything is Administrator-only.
//
//   GET    /api/documents               every document, with its processing status
//   POST   /api/documents/upload        multipart: file, plus optional title, category, description, enabled
//   POST   /api/documents/url           JSON: { url, title?, category?, description?, enabled? }
//   POST   /api/documents/reload        reload every document
//   POST   /api/documents/clear         { confirm: "CLEAR" }: delete everything (Administrator only)
//   POST   /api/documents/preview       multipart: file, or JSON: { url } or { text, format? }: what cleaning
//                                       would do (story 7); nothing is added, embedded or stored
//   GET    /api/documents/:id
//   PATCH  /api/documents/:id           JSON: title, source_url, category, description, enabled, revision
//   DELETE /api/documents/:id           remove the document, its file and its passages
//   POST   /api/documents/:id/file      multipart: file, revision: replace the file and reprocess
//   POST   /api/documents/:id/reload    rebuild its passages from its stored file or web page
//   GET    /api/documents/:id/file      download the stored original
import path from "node:path";

import express from "express";
import multer from "multer"; // parses multipart/form-data (file uploads)

import { CLEAR_CONFIRMATION, MAX_FILE_BYTES } from "../../../shared/datasetLimits.js";
import { requireRole } from "../auth.js";
import { CONTENT_TYPES } from "../ingestion/knowledgeBase.js";
import { FileIngestor } from "../ingestion/FileIngestor.js";
import { WebPageIngestor } from "../ingestion/WebPageIngestor.js";
import { ROLES } from "../roles.js";
import { BadRequest, documentErrorHandler } from "./documentErrors.js";


// memoryStorage keeps the upload as a Buffer in req.file.buffer; nothing is written to disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (FileIngestor.isSupported(file.originalname)) return cb(null, true);
    cb(new BadRequest("Only .pdf, .txt and .md files are supported."));
  },
});

/** Reads a positive whole-number :id into req.documentId, or answers 400. */
export function parseDocumentId(req, _res, next, id) {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return next(new BadRequest("Invalid document ID."));
  req.documentId = Number(id);
  next();
}

/** Send a document's stored original ({ bytes, filename } from knowledge.downloadFile) as a download. */
export function sendStoredFile(res, stored) {
  const ext = path.extname(stored.filename).toLowerCase();
  res.set({
    "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
    "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="document${ext}"; filename*=UTF-8''${encodeURIComponent(stored.filename)}`,
  });
  res.send(stored.bytes);
}

const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
// Multipart forms send "true"/"false" strings; JSON sends real booleans.
const flag = (value) => (value === undefined ? undefined : !(value === false || value === "false"));

/** A web address from the request, checked; a malformed or disallowed one is a 400 with the reason. */
function validUrl(raw) {
  const url = raw.trim();
  try {
    WebPageIngestor.normalizeUrl(url);
  } catch (err) {
    throw new BadRequest(err.message);
  }
  return url;
}

/** The optional settings a new document can come with. */
function settings(body = {}) {
  return { title: text(body.title), category: text(body.category), description: text(body.description), enabled: flag(body.enabled) };
}

function requireFile(req) {
  if (!req.file) throw new BadRequest('Attach a file in the "file" field.');
  return { buffer: req.file.buffer, fileName: req.file.originalname };
}

/** @param {{ knowledge: ReturnType<typeof import("../ingestion/knowledgeBase.js").createKnowledgeBase> }} options */
export function documentRoutes({ knowledge }) {
  const router = express.Router();
  router.use(requireRole(ROLES.DEVELOPER, ROLES.ADMINISTRATOR)); // before any upload is buffered

  router.param("id", parseDocumentId);

  router.get("/", async (_req, res) => {
    res.json({ documents: await knowledge.list() });
  });

  router.post("/upload", upload.single("file"), async (req, res) => {
    res.status(201).json(await knowledge.addFile({ ...requireFile(req), ...settings(req.body) }));
  });

  router.post("/url", async (req, res) => {
    const { url } = req.body ?? {};
    if (typeof url !== "string" || !url.trim()) throw new BadRequest('Send JSON like { "url": "https://..." }.');
    res.status(201).json(await knowledge.addUrl({ url: validUrl(url), ...settings(req.body) }));
  });

  // Developer story 7: preview cleaning. Accepts a file (multipart), or JSON with a web address or pasted text.
  router.post("/preview", upload.single("file"), async (req, res) => {
    if (req.file) {
      return res.json(await knowledge.preview({ file: { buffer: req.file.buffer, fileName: req.file.originalname } }));
    }
    const { url, text, format } = req.body ?? {};
    if (typeof url === "string" && url.trim()) {
      return res.json(await knowledge.preview({ url: validUrl(url) }));
    }
    if (typeof text === "string" && text.trim()) {
      return res.json(await knowledge.preview({ text, format: format === "markdown" ? "markdown" : "text" }));
    }
    throw new BadRequest("Send a file, a web address, or some text to preview.");
  });

  router.post("/reload", async (_req, res) => {
    res.json({ results: await knowledge.reloadAll() });
  });

  router.post("/clear", requireRole(ROLES.ADMINISTRATOR), async (req, res) => {
    if (req.body?.confirm !== CLEAR_CONFIRMATION) {
      throw new BadRequest(`To clear the dataset, send { "confirm": "${CLEAR_CONFIRMATION}" }.`);
    }
    res.json(await knowledge.clearAll());
  });

  router.get("/:id", async (req, res) => {
    res.json({ document: await knowledge.get(req.documentId) });
  });

  router.patch("/:id", async (req, res) => {
    res.json({ document: await knowledge.update(req.documentId, req.body) });
  });

  router.delete("/:id", async (req, res) => {
    res.json(await knowledge.remove(req.documentId));
  });

  router.post("/:id/file", upload.single("file"), async (req, res) => {
    const revision = Number(req.body?.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) throw new BadRequest("Include the document revision.");
    res.json(await knowledge.replaceFile(req.documentId, { ...requireFile(req), revision }));
  });

  router.post("/:id/reload", async (req, res) => {
    res.json(await knowledge.reload(req.documentId));
  });

  router.get("/:id/file", async (req, res) => {
    const stored = await knowledge.downloadFile(await knowledge.get(req.documentId));
    if (!stored) return res.status(404).json({ error: "No file has been stored for this document." });
    sendStoredFile(res, stored);
  });

  router.use(documentErrorHandler);
  return router;
}
