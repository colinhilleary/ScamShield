import { Router } from 'express';

import { ChatError, getChatReply } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';
import { logChatQuery } from '../usageLogs.js';

const MAX_MESSAGE_LENGTH = 2000;
// Earlier turns the client may send for context (10 question/answer exchanges), and the longest one.
export const MAX_HISTORY_TURNS = 20;
// Longer turns are cut to this, which keeps a full history well inside the 100 kB request limit (app.js).
export const MAX_HISTORY_TEXT_LENGTH = 4000;

/**
 * The conversation so far, as { role: 'user' | 'model', text } turns, oldest first. Returns null if the
 * client sent something malformed. Only the most recent MAX_HISTORY_TURNS are kept.
 */
export function parseHistory(history) {
  if (history === undefined) return [];
  if (!Array.isArray(history)) return null;
  const turns = [];
  for (const turn of history) {
    if (!turn || !['user', 'model'].includes(turn.role) || typeof turn.text !== 'string') return null;
    const text = turn.text.trim().slice(0, MAX_HISTORY_TEXT_LENGTH);
    if (text) turns.push({ role: turn.role, text });
  }
  return turns.slice(-MAX_HISTORY_TURNS);
}

/**
 * What to search the knowledge base for. A follow-up like "what should I do now?" says nothing about
 * the scam on its own, so the previous question is searched along with it.
 */
export function retrievalQuery(message, history) {
  const previousQuestion = history.findLast((turn) => turn.role === 'user')?.text;
  return previousQuestion ? `${previousQuestion}\n${message}` : message;
}

export function chatRoutes({ db, reply = getChatReply, retrieve = retrieveDatasetContext } = {}) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });
    const history = parseHistory(req.body?.history);
    if (!history) return res.status(400).json({ error: 'The conversation history is not valid.' });

    // Usage log (Administrator story 12): time every valid question, including ones that fail.
    const started = performance.now();
    // One numbered source per knowledge-base source, shared by all of its passages.
    const sources = [];
    try {
      const context = await retrieve(retrievalQuery(message, history));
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
        const answer = await reply(message, { passages, history });
        res.json({ reply: answer, sources,
          answerType: sources.length ? 'with_sources' : 'general',
          retrievalStatus: context.status });
      } catch (error) {
        if (!(error instanceof ChatError)) throw error;
        res.status(error.status).json({ error: error.message });
      }
    } finally {
      logChatQuery(db, {
        userId: req.user?.id ?? null,
        responseMs: performance.now() - started,
      });
    }
  });

  return router;
}
