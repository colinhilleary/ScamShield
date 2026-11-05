import { Router } from 'express';

import { getChatReply } from '../services/chat.js';

const MAX_MESSAGE_LENGTH = 2000;

export function chatRoutes() {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });
    res.json({ reply: await getChatReply(message) });
  });

  return router;
}
