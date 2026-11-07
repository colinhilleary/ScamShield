import fs from 'node:fs';
import path from 'node:path';

import express from 'express';

import { createSessions } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { datasetRoutes } from './routes/dataset.js';
import { createPdfExtractor } from './services/pdf.js';
import { quizRoutes } from './routes/quiz.js';
import { scannerRoutes } from './routes/scanner.js';
import { dashboardRoutes, developerRoutes } from './routes/staff.js';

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
 * @param {function} [options.extractPdf]  PDF extraction override for tests
 */
export function createApp({ db, production = false, clientDir, authLimit = { windowMs: 60_000, max: 20 }, chatReply, extractPdf = createPdfExtractor() }) {
  const app = express();
  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // JSON and raw PDF require a CORS preflight across origins. Only the
  // authenticated PDF endpoint accepts a binary body.
  app.use('/api', (req, res, next) => {
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const pdfUpload = req.method === 'POST' && /^\/dev\/documents\/extract-pdf\/?$/.test(req.path) && req.is('application/pdf');
    if (!safe && !req.is('application/json') && !pdfUpload) {
      return res.status(415).json({ error: 'Requests must be sent as JSON.' });
    }
    next();
  });
  const sessions = createSessions(db, { secure: production });
  app.use(sessions.middleware);
  // Authenticate dataset requests before buffering large document bodies.
  app.use('/api/dev/documents', datasetRoutes({ db, extractPdf }));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/auth', authRoutes({ db, sessions, limit: authLimit }));
  app.use('/api/chat', chatRoutes({ db, reply: chatReply }));
  app.use('/api/scan', scannerRoutes());
  app.use('/api/quiz', quizRoutes({ db }));
  app.use('/api/dev', developerRoutes());
  app.use('/api/dashboard', dashboardRoutes());
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // Serve the built React app, falling back to index.html for client-side routes.
  if (clientDir && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(path.join(clientDir, 'index.html'));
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
