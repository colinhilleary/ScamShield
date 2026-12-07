import { Router } from 'express';

import { requireRole } from '../auth.js';
import { ROLES } from '../roles.js';
import { AccuracyCheckError, runAccuracyCheck } from '../services/accuracy.js';
import { SupabaseError } from '../supabase/client.js';
import { getUsageLogs } from '../usageLogs.js';

// Developer user stories (handout #5-9). Add a `path` once a feature page exists.
const DEVELOPER_STORIES = [
  { number: 5, title: 'Define and update the dataset used by the RAG system', path: '/dev#dataset' },
  { number: 6, title: 'Ingest data using at least two distinct methods', path: '/dev#dataset' },
  { number: 7, title: 'Clean and preprocess data before ingestion', path: '/dev#preview-cleaning' },
  { number: 8, title: 'Select or construct prompts dynamically by question type' },
  { number: 9, title: 'Test response accuracy against known questions', path: '/dev#accuracy' },
];

// Administrator user stories (handout #10-12).
const ADMIN_STORIES = [
  { number: 10, title: 'Monitor system performance (latency, failures)', path: '/dashboard#system-performance' },
  { number: 11, title: "Manually clear or reload the chatbot's knowledge base", path: '/dashboard#knowledge-base' },
  { number: 12, title: 'View basic usage logs (queries, timestamps, response times)', path: '/dashboard#usage-logs' }
];

/**
 * `accuracyCheck` runs Developer story 9's known questions (runAccuracyCheck in services/accuracy.js); tests pass a fake.
 */
export function developerRoutes({ accuracyCheck = runAccuracyCheck } = {}) {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.get('/', (_req, res) => res.json({ stories: DEVELOPER_STORIES }));

  // Developer story 9: run the accuracy check. It takes a couple of minutes, so each result is sent as soon as it's
  // ready, one JSON object per line: { type: 'result', result }, then { type: 'done', summary } or { type: 'error', error }.
  // One run at a time, so two tabs can't double the Gemini usage; closing the page stops the run.
  let running = false;
  router.post('/accuracy', async (_req, res) => {
    if (running) return res.status(409).json({ error: 'The accuracy check is already running. Wait for it to finish.' });
    running = true;
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    const send = (line) => res.write(`${JSON.stringify(line)}\n`);
    try {
      const { summary } = await accuracyCheck({ signal: stop.signal, onResult: (result) => send({ type: 'result', result }) });
      send({ type: 'done', summary });
    } catch (error) {
      if (!(error instanceof AccuracyCheckError)) console.error('Accuracy check failed:', error);
      send({ type: 'error', error: error instanceof AccuracyCheckError ? error.message : 'The accuracy check failed. See the server log.' });
    } finally {
      running = false;
      res.end();
    }
  });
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
  // Administrator story 12: usage logs. ?days= picks the window (getUsageLogs keeps it to 1-90, default 7).
  router.get('/logs', (req, res) => res.json(getUsageLogs(db, { days: req.query.days })));
  return router;
}
