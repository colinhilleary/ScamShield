import { Router } from 'express';

import { ChatError, getChatReply } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';

const MAX_MESSAGE_LENGTH = 2000;

export function chatRoutes({ reply = getChatReply }) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });
    const sources = [];
    const context = await retrieveDatasetContext(message);
    const passages = context.passages.map((passage) => {
      let source = sources.find((item) => item.id === passage.document_id);
      if (!source) {
        source = { id: passage.document_id, number: sources.length + 1, title: passage.title,
          source_url: passage.source_url, revision: passage.revision };
        sources.push(source);
      }
      return { ...passage, source_number: source.number };
    });
    try {
      // Greetings and general questions still reach Gemini when retrieval has no match.
      res.json({ reply: await reply(message, { passages }), sources,
        answerType: sources.length ? 'with_sources' : 'general',
        retrievalStatus: context.implemented ? 'connected' : 'not_implemented' });
    } catch (error) {
      if (!(error instanceof ChatError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  });

  return router;
}
