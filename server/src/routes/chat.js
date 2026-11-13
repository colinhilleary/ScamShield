import { Router } from 'express';

import { ChatError, getChatReply } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';
import { logChatQuery } from '../usageLogs.js';

const MAX_MESSAGE_LENGTH = 2000;

export function chatRoutes({ db, reply = getChatReply, retrieve = retrieveDatasetContext } = {}) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });

    // Usage log (Administrator story 12): time every valid question, including ones that fail.
    const started = performance.now();
    let httpStatus = 500;
    let retrievalStatus = null;
    // One numbered source per knowledge-base source, shared by all of its passages.
    const sources = [];
    try {
      const context = await retrieve(message);
      retrievalStatus = context.status;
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
        const answer = await reply(message, { passages });
        httpStatus = 200;
        res.json({ reply: answer, sources,
          answerType: sources.length ? 'with_sources' : 'general',
          retrievalStatus: context.status });
      } catch (error) {
        if (!(error instanceof ChatError)) throw error;
        httpStatus = error.status;
        res.status(error.status).json({ error: error.message });
      }
    } finally {
      logChatQuery(db, {
        userId: req.user?.id ?? null,
        responseMs: performance.now() - started,
        httpStatus,
        retrievalStatus,
        sourceCount: sources.length,
        messageLength: message.length,
      });
    }
  });

  return router;
}