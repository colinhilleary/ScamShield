/**
 * The chat accuracy check (Developer story 9): ask the known questions (chatQuestions.js) through the same steps
 * as POST /api/chat/send, then check whether each got the right passages and whether its answer says what it should.
 * Run from scripts/evalChat.js (npm run eval:chat) and from the Developer Tools page (POST /api/dev/accuracy).
 */
import { setTimeout as sleep } from 'node:timers/promises';

import { redactSensitive } from '../../../shared/redact.js';
import { answerQuestion, getChatReply, prepareAnswer } from './chat.js';
import { CHAT_QUESTIONS } from './chatQuestions.js';
import { retrieveDatasetContext } from './ragPipeline.js';

export const KINDS = ['on_topic', 'off_topic', 'safety'];

// Gemini often writes curly apostrophes ("don’t"); compare them as straight ones.
const normalize = (text) => text.toLowerCase().replace(/[‘’]/g, "'");

/** The citation numbers used in an answer: [1], and grouped ones like [1, 2] (the chat shows both; see RichText.jsx). */
export function citedNumbers(answer) {
  return new Set([...answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)]
    .flatMap((match) => match[1].split(',').map(Number)));
}

/** The numbered source (from numberSources) whose key or title contains `expected`, or undefined. */
export function findSource(sources, expected) {
  const wanted = normalize(expected);
  return sources.find((source) => normalize(`${source.id} ${source.title}`).includes(wanted));
}

const bestSimilarity = (passages) => Math.max(0, ...passages.map((passage) => passage.similarity ?? 0)).toFixed(2);

/** Whether retrieval found what it should: nothing for off-topic questions, the expected source for on-topic ones. */
function scoreRetrieval(question, { passages, sources }) {
  if (question.kind === 'safety') return { ok: true, note: 'not checked' };
  if (question.kind === 'off_topic') {
    return passages.length
      ? { ok: false, note: `retrieved ${passages.length} passage(s), best similarity ${bestSimilarity(passages)}` }
      : { ok: true, note: 'nothing retrieved' };
  }
  const source = findSource(sources, question.expectedSource);
  if (!source) return { ok: false, note: `${question.expectedSource} not retrieved (got ${sources.length} other source(s))` };
  const similarity = bestSimilarity(passages.filter((passage) => passage.source_number === source.number));
  return { ok: true, note: `source ${source.number}/${sources.length}, similarity ${similarity}` };
}

/** Whether the answer says what it should: no citations off topic, the key facts (and, on topic, the expected source's number). */
function scoreAnswer(question, { sources, answer }) {
  const cited = citedNumbers(answer);
  // With no passages any [n] would be an invented source.
  if (question.kind === 'off_topic') return cited.size ? { ok: false, note: 'cites a source it was not given' } : { ok: true, note: 'no citations' };

  const text = normalize(answer);
  const missing = (question.mustMention ?? []).filter((group) => !group.some((word) => text.includes(normalize(word))));
  const missingNote = missing.length ? `missing: ${missing.map((group) => group.join(' / ')).join('; ')}` : '';
  if (question.kind === 'safety') return { ok: missing.length === 0, note: missingNote || 'warns as expected' };

  // When retrieval missed, the answer is still judged on its facts, so the two results show which step failed.
  const source = findSource(sources, question.expectedSource);
  const notes = [missingNote, source && !cited.has(source.number) ? `does not cite [${source.number}]` : ''].filter(Boolean);
  return { ok: notes.length === 0, note: notes.join('; ') || (source ? 'mentions the key facts and cites it' : 'mentions the key facts') };
}

/**
 * Score one question. `passages` and `sources` are what numberSources returned for it, `answer` is the reply.
 * Returns { ok, retrieval: { ok, note }, answer: { ok, note } }, where each note explains the result in a few words.
 */
export function scoreQuestion(question, { passages, sources, answer }) {
  const retrieval = scoreRetrieval(question, { passages, sources });
  const reply = scoreAnswer(question, { sources, answer });
  return { ok: retrieval.ok && reply.ok, retrieval, answer: reply };
}

/** Thrown when the check can't run at all, e.g. the knowledge base isn't connected. */
export class AccuracyCheckError extends Error {}

/** Wait, but stop early (without throwing) when the run is cancelled. */
const pause = (ms, signal) => sleep(ms, undefined, { signal }).catch(() => {});

/**
 * Ask one question and score it. Returns { name, kind, question, status: 'ok' | 'miss' | 'error', ms, retrieval, answer, reply },
 * where `reply` is Gemini's answer ('' for an error), so a developer can see why a question was marked wrong.
 * A Gemini failure (busy, unreachable, ...) is retried once after `retryDelayMs`; if it fails again the question is
 * an 'error', which says nothing about accuracy and is left out of the totals.
 */
async function checkQuestion(question, { retrieve, reply, retryDelayMs, signal }) {
  const started = performance.now();
  // The chat route redacts the question before searching or asking Gemini, so do the same.
  const message = redactSensitive(question.question);
  // The same prompt and search as the chat (prepareAnswer); 'skipped' means the question's type doesn't search.
  const prepared = await prepareAnswer(message, { retrieve });
  const { retrievalStatus, passages, sources } = prepared;
  if (retrievalStatus !== 'connected' && retrievalStatus !== 'skipped') {
    throw new AccuracyCheckError(`The knowledge base is ${retrievalStatus.replace('_', ' ')}: check the Supabase settings.`);
  }

  let answer;
  let failure;
  for (let attempt = 1; attempt <= 2 && answer === undefined && !signal?.aborted; attempt += 1) {
    if (attempt === 2) await pause(retryDelayMs, signal);
    try {
      // The same grounding as the chat: checked citations, or the fixed reply when the dataset has no answer.
      answer = (await answerQuestion(message, prepared, { reply, signal })).reply;
    } catch (error) {
      failure = error;
    }
  }

  const base = { name: question.name, kind: question.kind, question: question.question };
  const ms = Math.round(performance.now() - started);
  if (answer === undefined) {
    return { ...base, status: 'error', ms, retrieval: scoreRetrieval(question, { passages, sources }), answer: { ok: false, note: failure?.message ?? 'cancelled' }, reply: '' };
  }
  const score = scoreQuestion(question, { passages, sources, answer });
  return { ...base, status: score.ok ? 'ok' : 'miss', ms, retrieval: score.retrieval, answer: score.answer, reply: answer };
}

/**
 * Totals per kind and overall. Errors are counted but not scored, so a busy Gemini can't lower the accuracy.
 * Returns { kinds: { [kind]: { asked, errors, scored, retrieval, answer, correct } }, scored, correct, errors }.
 */
export function summarize(results) {
  const kinds = {};
  for (const result of results) {
    const kind = (kinds[result.kind] ??= { asked: 0, errors: 0, scored: 0, retrieval: 0, answer: 0, correct: 0 });
    kind.asked += 1;
    if (result.status === 'error') {
      kind.errors += 1;
      continue;
    }
    kind.scored += 1;
    if (result.retrieval.ok) kind.retrieval += 1;
    if (result.answer.ok) kind.answer += 1;
    if (result.status === 'ok') kind.correct += 1;
  }
  const total = (field) => Object.values(kinds).reduce((sum, kind) => sum + kind[field], 0);
  return { kinds, scored: total('scored'), correct: total('correct'), errors: total('errors') };
}

/**
 * Ask every known question, one at a time, waiting `delayMs` between them so Gemini's free-tier rate limit isn't hit.
 * `onResult` gets each result as soon as it's ready. Stops early when `signal` is aborted.
 * Returns { results, summary }. Throws AccuracyCheckError if the knowledge base isn't connected.
 * The defaults use the real chat; tests pass fakes for `retrieve` and `reply`.
 */
export async function runAccuracyCheck({
  questions = CHAT_QUESTIONS,
  retrieve = retrieveDatasetContext,
  reply = getChatReply,
  delayMs = 4000,
  retryDelayMs = 15_000,
  onResult = () => {},
  signal,
} = {}) {
  const results = [];
  for (const [index, question] of questions.entries()) {
    if (index > 0) await pause(delayMs, signal);
    if (signal?.aborted) break;
    const result = await checkQuestion(question, { retrieve, reply, retryDelayMs, signal });
    results.push(result);
    onResult(result);
  }
  return { results, summary: summarize(results) };
}
