import { Router } from 'express';

import { MAX_SCAN_TEXT } from '../../../shared/datasetLimits.js';
import { createScanner } from '../services/scanner.js';

/** End User story 13: POST /api/scan { text } -> scam-likelihood result (see services/scanner.js). */
export function scannerRoutes({ analyze = createScanner() } = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'This field is required.' });
    if (text.length > MAX_SCAN_TEXT) {
      return res.status(400).json({ error: `Please keep it under ${MAX_SCAN_TEXT.toLocaleString('en-US')} characters.` });
    }
    res.json(await analyze(text));
  });

  return router;
}
