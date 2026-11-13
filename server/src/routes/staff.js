import { Router } from 'express';

import { requireRole } from '../auth.js';
import { ROLES } from '../roles.js';
import { getUsageLogs } from '../usageLogs.js';

// Developer user stories (handout #5-9). Add a `path` once a feature page exists.
const DEVELOPER_STORIES = [
  { number: 5, title: 'Define and update the dataset used by the RAG system', path: '/dev#dataset' },
  { number: 6, title: 'Ingest data using at least two distinct methods', path: '/dev#dataset' },
  { number: 7, title: 'Clean and preprocess data before ingestion' },
  { number: 8, title: 'Select or construct prompts dynamically by question type' },
  { number: 9, title: 'Test response accuracy against known questions' },
];

// Administrator user stories (handout #10-12).
const ADMIN_STORIES = [
  { number: 10, title: 'Monitor system performance (latency, failures)' },
  { number: 11, title: "Manually clear or reload the chatbot's knowledge base", path: '/dashboard#knowledge-base' },
  { number: 12, title: 'View basic usage logs (queries, timestamps, response times)', path: '/dashboard#usage-logs' }
];

export function developerRoutes() {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.get('/', (_req, res) => res.json({ stories: DEVELOPER_STORIES }));
  return router;
}

export function dashboardRoutes({ db }) {
  const router = Router();
  router.use(requireRole(ROLES.ADMINISTRATOR));
  router.get('/', (_req, res) => res.json({ stories: ADMIN_STORIES }));
  // Administrator story 12: usage logs. ?days= picks the window (1-90, default 7).
  router.get('/logs', (req, res) => {
    const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 7));
    res.json(getUsageLogs(db, { days }));
  });
  return router;
}
export function dashboardRoutes() {
  const router = Router();
  router.use(requireRole(ROLES.ADMINISTRATOR));
  router.get('/', (_req, res) => res.json({ stories: ADMIN_STORIES }));
  return router;
}
