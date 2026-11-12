import { Router } from 'express';

import { ChatError, getChatReply } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';

const MAX_MESSAGE_LENGTH = 2000;

export function chatRoutes({ reply = getChatReply, retrieve = retrieveDatasetContext } = {}) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });
    // One numbered source per knowledge-base source, shared by all of its passages.
    const sources = [];
    const context = await retrieve(message);
    const passages = context.passages.map((passage) => {
      let source = sources.find((item) => item.id === passage.source_key);
      if (!source) {
        source = { id: passage.source_key, number: sources.length + 1, title: passage.title,
          source_url: passage.source_url };
        sources.push(source);
      }
      return { ...passage, source_number: source.number };
    });
    try {
      // Greetings and general questions still reach Gemini when retrieval has no match.
      res.json({ reply: await reply(message, { passages }), sources,
        answerType: sources.length ? 'with_sources' : 'general',
        retrievalStatus: context.status });
    } catch (error) {
      if (!(error instanceof ChatError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  });

  return router;
}
