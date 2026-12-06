import { Router } from 'express';

import { ChatError, getChatReply } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';
import { logChatQuery } from '../usageLogs.js';

const MAX_MESSAGE_LENGTH = 2000;
// Conversation memory: the client sends the earlier turns with each question. Only the most recent
// turns are kept, and each is trimmed, so a long conversation can't grow the Gemini request without limit.
export const MAX_HISTORY_MESSAGES = 10;
export const MAX_HISTORY_TEXT_LENGTH = 4000;
const HISTORY_ROLES = ['user', 'assistant'];

class BadHistory extends Error {}

/** Check the earlier turns ({ role: 'user' | 'assistant', text }) and keep the most recent ones. */
function parseHistory(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new BadHistory();
  return raw.slice(-MAX_HISTORY_MESSAGES).map((turn) => {
    const text = typeof turn?.text === 'string' ? turn.text.trim() : '';
    if (!HISTORY_ROLES.includes(turn?.role) || !text) throw new BadHistory();
    return { role: turn.role, text: text.slice(0, MAX_HISTORY_TEXT_LENGTH) };
  });
}

/** Give each knowledge-base source one number, shared by all of its passages, for the [n] citations. */
function numberSources(retrieved) {
  const sources = [];
  const passages = retrieved.map((passage) => {
    let source = sources.find((item) => item.id === passage.source_key);
    if (!source) {
      source = { id: passage.source_key, number: sources.length + 1, title: passage.title,
        source_url: passage.source_url, document_id: passage.document_id };
      sources.push(source);
    }
    return { ...passage, source_number: source.number };
  });
  return { passages, sources };
}

export function chatRoutes({ db, reply = getChatReply, retrieve = retrieveDatasetContext } = {}) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Please type a message.' });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'That message is too long.' });
    let history;
    try {
      history = parseHistory(req.body.history);
    } catch {
      return res.status(400).json({ error: 'The conversation history could not be read. Please refresh the page.' });
    }

    // A follow-up like "What should I do next?" means little on its own, so search with the previous question too.
    const previousQuestion = history.findLast((turn) => turn.role === 'user')?.text;
    const retrievalQuery = previousQuestion ? `${previousQuestion}\n${message}` : message;

    // Usage log (Administrator story 12): time every valid question, including ones that fail.
    const started = performance.now();
    try {
      const context = await retrieve(retrievalQuery);
      const { passages, sources } = numberSources(context.passages);
      // Greetings and general questions still reach Gemini when retrieval has no match.
      const answer = await reply(message, { passages, history });
      res.locals.retrievalUnavailable = context.status === 'unavailable';
      res.json({ reply: answer, sources,
        answerType: sources.length ? 'with_sources' : 'general',
        retrievalStatus: context.status });
    } catch (error) {
      if (!(error instanceof ChatError)) throw error;
      res.status(error.status).json({ error: error.message });
    } finally {
      logChatQuery(db, { userId: req.user?.id ?? null, responseMs: performance.now() - started });
    }
  });

  return router;
}
