import { Router } from 'express';

import { createScanner } from '../services/scanner.js';

export const MAX_TEXT_LENGTH = 10000;

/** End User story 13: POST /api/scan { text } -> scam-likelihood result (see services/scanner.js). */
export function scannerRoutes({ analyze = createScanner() } = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'This field is required.' });
    if (text.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ error: `Please keep it under ${MAX_TEXT_LENGTH.toLocaleString('en-US')} characters.` });
    }
    res.json(await analyze(text));
  });

  return router;
}
