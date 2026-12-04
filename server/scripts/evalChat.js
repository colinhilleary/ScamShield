// Developer story 9: ask the chat the known questions and report how accurate it is.
// Usage: npm run eval:chat   (needs GEMINI_API_KEY and Supabase in .env, with docs/samples/ ingested)
// Runs the same steps as POST /api/chat/send (redact, retrieve, number the sources, ask Gemini), without the server.
// Waits 4 s between questions (set CHAT_EVAL_DELAY_MS) so Gemini's free-tier rate limit doesn't fail them.
// The offline tests check the scoring alone; this checks the whole chat, so run it after changing the prompt,
// MIN_SIMILARITY or the knowledge base.
import { redactSensitive } from '../../shared/redact.js';
import { scoreQuestion } from '../src/services/accuracy.js';
import { getChatReply } from '../src/services/chat.js';
import { numberSources, retrieveDatasetContext } from '../src/services/ragPipeline.js';
import { CHAT_QUESTIONS } from '../test/fixtures/chatQuestions.js';

const delayMs = Number(process.env.CHAT_EVAL_DELAY_MS ?? 4000);
const totals = {}; // per kind: { asked, retrieval, answer, correct }

for (const [index, question] of CHAT_QUESTIONS.entries()) {
  if (index > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  const started = performance.now();
  const message = redactSensitive(question.question);
  const context = await retrieveDatasetContext(message);
  if (context.status !== 'connected') {
    console.error(`The knowledge base is ${context.status.replace('_', ' ')}: check the Supabase settings in .env.`);
    process.exit(1);
  }
  const { passages, sources } = numberSources(context.passages);
  let answer = '';
  let error = '';
  try {
    answer = await getChatReply(message, { passages });
  } catch (failure) {
    error = failure.message;
  }
  const ms = Math.round(performance.now() - started);
  const score = error
    ? { ok: false, retrieval: scoreQuestion(question, { passages, sources, answer: '' }).retrieval, answer: { ok: false, note: error } }
    : scoreQuestion(question, { passages, sources, answer });

  const kind = (totals[question.kind] ??= { asked: 0, retrieval: 0, answer: 0, correct: 0 });
  kind.asked += 1;
  if (score.retrieval.ok) kind.retrieval += 1;
  if (score.answer.ok) kind.answer += 1;
  if (score.ok) kind.correct += 1;

  console.log(`${score.ok ? 'ok  ' : 'MISS'}  ${question.kind.padEnd(9)} ${String(ms).padStart(5)} ms  ${question.name}`);
  if (!score.ok) {
    console.log(`        retrieval: ${score.retrieval.note}`);
    console.log(`        answer:    ${score.answer.note}`);
  }
}

const percent = (part, whole) => `${part}/${whole} (${Math.round((100 * part) / whole)}%)`;
console.log('');
for (const [kind, { asked, retrieval, answer, correct }] of Object.entries(totals)) {
  console.log(`${kind.padEnd(9)}  retrieval ${percent(retrieval, asked).padEnd(11)}  answer ${percent(answer, asked).padEnd(11)}  correct ${percent(correct, asked)}`);
}
const correct = Object.values(totals).reduce((sum, kind) => sum + kind.correct, 0);
console.log(`\n${percent(correct, CHAT_QUESTIONS.length)} questions fully correct.`);
process.exitCode = correct === CHAT_QUESTIONS.length ? 0 : 1;
