import { Router } from 'express';

import { MAX_CHAT_MESSAGE, MAX_HISTORY_MESSAGES, MAX_HISTORY_TEXT_LENGTH } from '../../../shared/datasetLimits.js';
import { redactSensitive } from '../../../shared/redact.js';
import { ChatError, getChatReply, prepareAnswer } from '../services/chat.js';
import { retrieveDatasetContext } from '../services/ragPipeline.js';
import { logChatQuery } from '../usageLogs.js';

// Conversation memory: the client sends the earlier turns with each question. Only the most recent
// turns are kept (MAX_HISTORY_*), and each is trimmed, so a long conversation can't grow the Gemini request without limit.
const HISTORY_ROLES = ['user', 'assistant'];

class BadHistory extends Error {}

/** Check the earlier turns ({ role: 'user' | 'assistant', text }) and keep the most recent ones. */
function parseHistory(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new BadHistory();
  return raw.slice(-MAX_HISTORY_MESSAGES).map((turn) => {
    const text = typeof turn?.text === 'string' ? turn.text.trim() : '';
    if (!HISTORY_ROLES.includes(turn?.role) || !text) throw new BadHistory();
    return { role: turn.role, text: redactSensitive(text).slice(0, MAX_HISTORY_TEXT_LENGTH) };
  });
}

export function chatRoutes({ db, reply = getChatReply, retrieve = retrieveDatasetContext } = {}) {
  const router = Router();

  router.post('/send', async (req, res) => {
    const typed = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!typed) return res.status(400).json({ error: 'Please type a message.' });
    if (typed.length > MAX_CHAT_MESSAGE) return res.status(400).json({ error: 'That message is too long.' });
    // Card numbers, ID numbers and codes never reach Gemini or the search; the chat doesn't need them.
    const message = redactSensitive(typed);
    let history;
    try {
      history = parseHistory(req.body.history);
    } catch {
      return res.status(400).json({ error: 'The conversation history could not be read. Please refresh the page.' });
    }

    // A follow-up like "What should I do next?" means little on its own, so search with the previous question too.
    const previousQuestion = history.findLast((turn) => turn.role === 'user')?.text;
    const retrievalQuery = previousQuestion ? `${previousQuestion}\n${message}` : message;

    // Usage log (Administrator stories 10 and 12): time every valid question and record whether it failed.
    const started = performance.now();
    let httpStatus = 500; // stays 500 if something crashes
    let intent = null;
    try {
      // The question's type (Developer story 8) picks its prompt, and whether to search the dataset at all.
      const { prompt, retrievalStatus, passages, sources } = await prepareAnswer(message, { retrievalQuery, retrieve });
      intent = prompt.intent;
      // Greetings and general questions still reach Gemini when retrieval has no match.
      const answer = await reply(message, { passages, history, prompt });
      httpStatus = 200;
      res.locals.retrievalUnavailable = retrievalStatus === 'unavailable';
      res.json({ reply: answer, sources,
        answerType: sources.length ? 'with_sources' : 'general',
        retrievalStatus, intent, intentLabel: prompt.label });
    } catch (error) {
      if (!(error instanceof ChatError)) throw error;
      httpStatus = error.status;
      res.status(error.status).json({ error: error.message });
    } finally {
      logChatQuery(db, { userId: req.user?.id ?? null, responseMs: performance.now() - started, httpStatus, question: message,
        intent });
    }
  });

  return router;
}
