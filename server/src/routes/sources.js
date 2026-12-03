// Citations: lets anyone (no login needed, like the chat) download the original file of a document the
// chatbot cites, so they can read the source for themselves.
//
//   GET /api/sources/:id/file   the stored original, only while the document is switched on
//
// Documents that are switched off are answered like missing ones: the chatbot doesn't use them, so
// they aren't public. Web pages have no stored file; the chat links to the page itself instead.
import express from "express";

import { documentErrorHandler } from "./documentErrors.js";
import { handle, parseDocumentId, sendStoredFile } from "./documents.js";

const NOT_AVAILABLE = "This source is not available.";

/** @param {{ knowledge: ReturnType<typeof import("../ingestion/knowledgeBase.js").createKnowledgeBase> }} options */
export function sourceRoutes({ knowledge }) {
  const router = express.Router();
  router.param("id", parseDocumentId);

  router.get("/:id/file", handle(async (req, res) => {
    const document = await knowledge.get(req.documentId);
    if (!document.enabled) return res.status(404).json({ error: NOT_AVAILABLE });
    const stored = await knowledge.downloadFile(req.documentId);
    if (!stored) return res.status(404).json({ error: NOT_AVAILABLE });
    sendStoredFile(res, stored);
  }));

  router.use(documentErrorHandler);
  return router;
}
