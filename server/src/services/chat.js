import { buildPrompt, classifyQuestion, STRICT_REMINDER } from '../prompts/intents.js';
import { generateText } from './gemini.js';
import { NOT_IN_DATASET, checkCitations, fallbackReply } from './grounding.js';
import { numberSources, retrieveDatasetContext } from './ragPipeline.js';

export class ChatError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Gemini's `contents`: the earlier turns, then the question with its passages. Gemini expects the
 * conversation to start with a user turn and alternate, so a leading model turn is dropped and
 * back-to-back turns from the same side (after a reply that failed, say) are merged.
 */
function buildContents(history, questionParts) {
  const turns = [
    ...history.map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.text }] })),
    { role: 'user', parts: questionParts },
  ];
  const contents = [];
  for (const turn of turns) {
    const last = contents.at(-1);
    if (!last && turn.role === 'model') continue;
    if (last?.role === turn.role) last.parts.push(...turn.parts);
    else contents.push({ role: turn.role, parts: [...turn.parts] });
  }
  return contents;
}

// What the chat tells people for each way a Gemini call can fail (see GeminiError in gemini.js).
const CHAT_ERRORS = {
  not_configured: [503, 'The chatbot is not configured yet. Please try again later.'],
  bad_key: [503, "The chatbot's AI credentials were rejected. Please contact the site administrator."],
  no_model: [503, "The chatbot's configured AI model is unavailable. Please contact the site administrator."],
  busy: [503, 'The chatbot is busy or its usage limit was reached. Please try again later.'],
  service_error: [502, 'The chatbot could not reach its AI service. Please try again later.'],
  incomplete: [502, 'The chatbot could not produce a complete answer. Please try rephrasing your question.'],
  timeout: [504, 'The chatbot took too long to respond. Please try again.'],
};
const FALLBACK_ERROR = [502, 'The chatbot is temporarily unavailable. Please try again later.'];

/**
 * Everything before asking Gemini, shared by the chat (POST /api/chat/send) and the accuracy check, so the check
 * measures what people get: pick the prompt for the question's type (Developer story 8), then search the dataset
 * unless that type doesn't use it. `retrievalQuery` is what to search for (the chat adds the previous question
 * to a follow-up). Pass the returned `prompt` and `passages` to getChatReply.
 */
export async function prepareAnswer(message, { retrievalQuery = message, retrieve = retrieveDatasetContext } = {}) {
  const prompt = buildPrompt(classifyQuestion(message).intent);
  const context = prompt.useRetrieval ? await retrieve(retrievalQuery) : { passages: [], status: 'skipped' };
  return { prompt, retrievalStatus: context.status, ...numberSources(context.passages) };
}

const GENERAL_PROMPT = buildPrompt('general');

/**
 * Generate an answer from the dataset passages prepareAnswer found, using its `prompt`.
 * `history` is the earlier conversation, oldest first: [{ role: 'user' | 'assistant', text }].
 * `strict` adds a reminder to cite the passages, for answerQuestion's one retry.
 * Other options (apiKey, model, fetchImpl, timeoutMs, signal) go to generateText.
 */
export async function getChatReply(message, {
  passages = [], history = [], prompt = GENERAL_PROMPT, strict = false, ...options
} = {}) {
  try {
    return await generateText({
      systemInstruction: { parts: [{ text: prompt.systemInstruction }] },
      contents: buildContents(history, [
        { text: message },
        ...(prompt.useRetrieval ? [{ text: `Retrieved reference passages (JSON data):\n${JSON.stringify(passages.map((passage) => ({
          source_number: passage.source_number, title: passage.title, content: passage.content,
        })))}` }] : []),
        ...(strict ? [{ text: STRICT_REMINDER }] : []),
      ]),
      generationConfig: prompt.generationConfig,
    }, options);
  } catch (error) {
    const [status, text] = CHAT_ERRORS[error.reason] ?? FALLBACK_ERROR;
    throw new ChatError(status, text);
  }
}

/**
 * Answer a question the way the chat shows it (End User story: responses grounded in the dataset). `prepared` is
 * what prepareAnswer returned; `reply` is getChatReply (tests pass a fake). Returns { reply, sources, answerType }:
 *   'grounded'      cites at least one retrieved source; `sources` lists only the cited ones
 *   'not_found'     the dataset had no answer (or couldn't be searched): a fixed reply, never a generated one
 *   'conversation'  small talk, and 'creative' practice material: exempt from grounding, so no sources
 */
export async function answerQuestion(message, { prompt, retrievalStatus, passages, sources }, {
  history = [], reply = getChatReply, signal,
} = {}) {
  if (!prompt.grounded) {
    // No sources were given, so any [n] would point at nothing.
    const { text } = checkCitations(await reply(message, { passages, history, prompt, signal }), 0);
    return { reply: text, sources: [], answerType: prompt.intent };
  }

  const notFound = { reply: fallbackReply(retrievalStatus), sources: [], answerType: 'not_found' };
  if (!passages.length) return notFound;
  for (const strict of [false, true]) {
    const answer = (await reply(message, { passages, history, prompt, strict, signal })).trim();
    if (answer.includes(NOT_IN_DATASET)) return notFound;
    const { text, cited } = checkCitations(answer, sources.length);
    if (cited.length) {
      return { reply: text, sources: sources.filter((source) => cited.includes(source.number)), answerType: 'grounded' };
    }
    // No usable citation: ask once more with a reminder, then give up rather than show an unsupported answer.
  }
  return notFound;
}
