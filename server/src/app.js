import fs from 'node:fs';
import path from 'node:path';

import express from 'express';

import { createSessions } from './auth.js';
import { createKnowledgeBase } from './ingestion/knowledgeBase.js';
import { createPerformanceStore, monitorApiRequests } from './performance.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { documentRoutes } from './routes/documents.js';
import { quizRoutes } from './routes/quiz.js';
import { scannerRoutes } from './routes/scanner.js';
import { sourceRoutes } from './routes/sources.js';
import { dashboardRoutes, developerRoutes } from './routes/staff.js';

/** Sent by the client's api.upload() so multipart uploads pass the JSON-only check. */
export const UPLOAD_HEADER_VALUE = 'ScamShield';

/**
 * Build the Express app. Everything environment-specific is passed in so tests
 * can use an in-memory database.
 *
 * @param {object} options
 * @param {import('node:sqlite').DatabaseSync} options.db
 * @param {boolean} [options.production]  secure cookies, trust the host's proxy
 * @param {string} [options.clientDir]    built React app to serve (client/dist)
 * @param {{windowMs: number, max: number}} [options.authLimit]  login/signup rate limit
 * @param {function} [options.chatReply]  reply provider override for offline tests
 * @param {function} [options.chatRetrieve]  knowledge-base retrieval override for offline tests
 * @param {function} [options.scanAnalyze]  scam-check override for offline tests (see services/scanner.js createScanner)
 * @param {function} [options.accuracyCheck]  accuracy-check override for offline tests (see services/accuracy.js)
 * @param {object} [options.knowledge]  the dataset (documents, files, passages); see ingestion/knowledgeBase.js
 * @param {object} [options.performanceStore]  performance persistence and reporting; see performance.js
 */
export function createApp({
  db, production = false, clientDir, authLimit = { windowMs: 60_000, max: 20 }, chatReply, chatRetrieve,
  scanAnalyze, accuracyCheck, knowledge = createKnowledgeBase(), performanceStore = createPerformanceStore(),
}) {
  const app = express();
  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1);

  app.use('/api', monitorApiRequests(performanceStore));

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // The API only accepts JSON. Browsers can't send cross-site JSON without a CORS
  // preflight, which together with SameSite cookies protects against CSRF.
  // File uploads are the one exception: multipart is allowed only with the
  // X-Requested-With header, and a custom header also forces a preflight.
  app.use('/api', (req, res, next) => {
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const upload = req.is('multipart/form-data') && req.get('X-Requested-With') === UPLOAD_HEADER_VALUE;
    if (!safe && !upload && !req.is('application/json')) {
      return res.status(415).json({ error: 'Requests must be sent as JSON.' });
    }
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  const sessions = createSessions(db, { secure: production });
  // Only API requests need to know who is signed in; static files and the page itself don't.
  app.use('/api', sessions.middleware);

  app.use('/api/auth', authRoutes({ db, sessions, limit: authLimit }));
  app.use('/api/chat', chatRoutes({ db, reply: chatReply, retrieve: chatRetrieve }));
  app.use('/api/scan', scannerRoutes({ analyze: scanAnalyze }));
  app.use('/api/quiz', quizRoutes({ db }));
  app.use('/api/dev', developerRoutes({ accuracyCheck }));
  app.use('/api/dashboard', dashboardRoutes({ db, performanceStore }));
  app.use('/api/documents', documentRoutes({ knowledge }));
  app.use('/api/sources', sourceRoutes({ knowledge }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // Serve the built React app, falling back to index.html for client-side routes.
  if (clientDir && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      // `root` keeps the dot-folder check to the file name, so this also works from a folder like .claude/worktrees.
      res.sendFile('index.html', { root: clientDir });
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The uploaded file or document is too large.' });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid request.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our end.' });
  });

  return app;
}
