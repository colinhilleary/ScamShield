import { Router } from 'express';

import { requireRole } from '../auth.js';
import { buildPrompt, classifyQuestion, INTENTS } from '../prompts/intents.js';
import { ROLES } from '../roles.js';
import { AccuracyCheckError, runAccuracyCheck } from '../services/accuracy.js';
import { SYSTEM_INSTRUCTION } from '../services/chat.js';
import { SupabaseError } from '../supabase/client.js';
import { getUsageLogs } from '../usageLogs.js';

// Developer user stories (handout #5-9). Add a `path` once a feature page exists.
const DEVELOPER_STORIES = [
  { number: 5, title: 'Define and update the dataset used by the RAG system', path: '/dev#dataset' },
  { number: 6, title: 'Ingest data using at least two distinct methods', path: '/dev#dataset' },
  { number: 7, title: 'Clean and preprocess data before ingestion', path: '/dev#preview-cleaning' },
  { number: 8, title: 'Select or construct prompts dynamically by question type', path: '/dev#prompts' },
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

  // Developer story 8: every question type, and what prompt a given question would get.
  router.get('/prompts', (_req, res) => {
    res.json({ baseInstruction: SYSTEM_INSTRUCTION, intents: Object.entries(INTENTS).map(([id, template]) => ({ id, ...template })) });
  });
  router.post('/prompts/preview', (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a question to preview.' });
    const { intent, reason } = classifyQuestion(message);
    res.json({ reason, ...buildPrompt(intent, SYSTEM_INSTRUCTION) });
  });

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
