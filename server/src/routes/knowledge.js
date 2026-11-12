// Managing what's already in the knowledge base (Administrator story 11).
// Open to Administrators (the story) and Developers (who build the knowledge base).
//   GET  /api/knowledge/sources   one entry per source, newest first
//   POST /api/knowledge/reload    { sourceKey } reloads one source; {} reloads every source
//   POST /api/knowledge/remove    { sourceKey } removes one source
//   POST /api/knowledge/clear     { confirm: "CLEAR" } deletes everything
import express from "express";

import { requireRole } from "../auth.js";
import { ROLES } from "../roles.js";
import { clearAll, listSources, reloadAll, reloadSource, removeSource } from "../ingestion/knowledgeBase.js";
import { BadRequest, knowledgeErrorHandler } from "./knowledgeErrors.js";

export const CLEAR_CONFIRMATION = "CLEAR";

// Wrap an async handler so errors reach the error handler
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

function sourceKeyFrom(req, { required }) {
  const { sourceKey } = req.body ?? {};
  if (sourceKey === undefined && !required) return undefined;
  if (typeof sourceKey !== "string" || !sourceKey) throw new BadRequest('Send JSON like { "sourceKey": "file:guide.pdf" }.');
  return sourceKey;
}

export function knowledgeRoutes() {
  const router = express.Router();
  router.use(requireRole(ROLES.ADMINISTRATOR, ROLES.DEVELOPER));

  router.get("/sources", handle(async (_req, res) => {
    res.json({ sources: await listSources() });
  }));

  router.post("/reload", handle(async (req, res) => {
    const sourceKey = sourceKeyFrom(req, { required: false });
    if (sourceKey) {
      const { source, chunks } = await reloadSource(sourceKey);
      return res.json({ results: [{ sourceKey, source, ok: true, chunks }] });
    }
    res.json({ results: await reloadAll() });
  }));

  router.post("/remove", handle(async (req, res) => {
    res.json(await removeSource(sourceKeyFrom(req, { required: true })));
  }));

  router.post("/clear", handle(async (req, res) => {
    if (req.body?.confirm !== CLEAR_CONFIRMATION) {
      throw new BadRequest(`To clear the knowledge base, send { "confirm": "${CLEAR_CONFIRMATION}" }.`);
    }
    res.json(await clearAll());
  }));

  router.use(knowledgeErrorHandler);
  return router;
}
