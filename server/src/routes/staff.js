import { Router } from 'express';

import { requireRole } from '../auth.js';
import { buildPrompt, classifyQuestion, INTENTS } from '../prompts/intents.js';
import { ROLES } from '../roles.js';
import { SYSTEM_INSTRUCTION } from '../services/chat.js';
import { getUsageLogs } from '../usageLogs.js';

const DEVELOPER_STORIES = [
  { number: 5, title: 'Define and update the dataset used by the RAG system', path: '/dev#dataset' },
  { number: 6, title: 'Ingest data using at least two distinct methods', path: '/dev#dataset' },
  { number: 7, title: 'Clean and preprocess data before ingestion' },
  { number: 8, title: 'Select or construct prompts dynamically by question type', path: '/dev#prompts' },
  { number: 9, title: 'Test response accuracy against known questions' },
];

const ADMIN_STORIES = [
  { number: 10, title: 'Monitor system performance (latency, failures)' },
  { number: 11, title: "Manually clear or reload the chatbot's knowledge base", path: '/dashboard#knowledge-base' },
  { number: 12, title: 'View basic usage logs (queries, timestamps, response times)', path: '/dashboard#usage-logs' },
];

export function developerRoutes() {
  const router = Router();
  router.use(requireRole(ROLES.DEVELOPER));
  router.get('/', (_req, res) => res.json({ stories: DEVELOPER_STORIES }));

  router.get('/prompts', (_req, res) => {
    res.json({
      baseInstruction: SYSTEM_INSTRUCTION,
      intents: Object.entries(INTENTS).map(([id, template]) => ({ id, ...template })),
    });
  });
  router.post('/prompts/preview', (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a question to preview.' });
    const { intent, reason } = classifyQuestion(message);
    res.json({ reason, ...buildPrompt(intent, SYSTEM_INSTRUCTION) });
  });
  return router;
}

export function dashboardRoutes({ db }) {
  const router = Router();
  router.use(requireRole(ROLES.ADMINISTRATOR));
  router.get('/', (_req, res) => res.json({ stories: ADMIN_STORIES }));
  router.get('/logs', (req, res) => {
    const days = Math.min(90, Math.max(1, Number.parseInt(req.query.days, 10) || 7));
    res.json(getUsageLogs(db, { days }));
  });
  return router;
}