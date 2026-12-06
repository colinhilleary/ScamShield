import { Router } from 'express';

import { requireRole } from '../auth.js';
import { ROLES } from '../roles.js';
import { SupabaseError } from '../supabase/client.js';
import { getUsageLogs } from '../usageLogs.js';

// Developer user stories (handout #5-9). Add a `path` once a feature page exists.
const DEVELOPER_STORIES = [
  { number: 5, title: 'Define and update the dataset used by the RAG system', path: '/dev#dataset' },
  { number: 6, title: 'Ingest data using at least two distinct methods', path: '/dev#dataset' },
  { number: 7, title: 'Clean and preprocess data before ingestion', path: '/dev#preview-cleaning' },
  { number: 8, title: 'Select or construct prompts dynamically by question type' },
  { number: 9, title: 'Test response accuracy against known questions' },
];

// Administrator user stories (handout #10-12).
const ADMIN_STORIES = [
  { number: 10, title: 'Monitor system performance (latency, failures)', path: '/dashboard#system-performance' },
  { number: 11, title: "Manually clear or reload the chatbot's knowledge base", path: '/dashboard#knowledge-base' },
  { number: 12, title: 'View basic usage logs (queries, timestamps, response times)', path: '/dashboard#usage-logs' }
];

export function developerRoutes() {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.get('/', (_req, res) => res.json({ stories: DEVELOPER_STORIES }));
  return router;
}

export function dashboardRoutes({ db, performanceStore }) {
  const router = Router();
  router.use(requireRole(ROLES.ADMINISTRATOR));
  router.get('/', (_req, res) => res.json({ stories: ADMIN_STORIES }));
  router.get('/performance', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await performanceStore.summarize({ days: req.query.days }));
    } catch (error) {
      if (!(error instanceof SupabaseError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  });
  // Administrator story 12: usage logs. ?days= picks the window (1-90, default 7).
  router.get('/logs', (req, res) => {
    const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 7));
    res.json(getUsageLogs(db, { days }));
  });
  return router;
}
