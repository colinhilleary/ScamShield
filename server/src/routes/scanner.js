import { Router } from 'express';

import { analyzeText } from '../services/scanner.js';

const MAX_TEXT_LENGTH = 10000;

export function scannerRoutes() {
  const router = Router();

  router.post('/', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'This field is required.' });
    if (text.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ error: `Please keep it under ${MAX_TEXT_LENGTH} characters.` });
    }
    res.json(await analyzeText(text));
  });

  return router;
}
