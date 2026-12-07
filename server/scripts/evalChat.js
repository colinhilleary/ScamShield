// Developer story 9: ask the chat the known questions and report how accurate it is.
// Usage: npm run eval:chat   (needs GEMINI_API_KEY and Supabase in .env, with docs/samples/ ingested)
// The same check runs from the Developer Tools page. See runAccuracyCheck in src/services/accuracy.js.
// Waits 4 s between questions (set CHAT_EVAL_DELAY_MS) so Gemini's free-tier rate limit doesn't fail them.
// Run it after changing the prompt, MIN_SIMILARITY or the knowledge base.
import { AccuracyCheckError, runAccuracyCheck } from '../src/services/accuracy.js';

const percent = (part, whole) => (whole ? `${part}/${whole} (${Math.round((100 * part) / whole)}%)` : '-');

function printResult(result) {
  console.log(`${result.status.toUpperCase().padEnd(5)} ${result.kind.padEnd(9)} ${String(result.ms).padStart(5)} ms  ${result.name}`);
  if (result.status === 'ok') return;
  console.log(`        retrieval: ${result.retrieval.note}`);
  console.log(`        answer:    ${result.answer.note}`);
  if (result.status !== 'miss') return;
  // The reply shows why it missed; long ones are cut so the summary stays readable.
  const reply = result.reply.replace(/\s+/g, ' ').trim();
  console.log(`        reply:     ${reply.length > 300 ? `${reply.slice(0, 300)}…` : reply}`);
}

try {
  const { summary } = await runAccuracyCheck({
    delayMs: Number(process.env.CHAT_EVAL_DELAY_MS ?? 4000),
    onResult: printResult,
  });
  console.log('');
  for (const [kind, totals] of Object.entries(summary.kinds)) {
    console.log(`${kind.padEnd(9)}  retrieval ${percent(totals.retrieval, totals.scored).padEnd(11)}  `
      + `answer ${percent(totals.answer, totals.scored).padEnd(11)}  correct ${percent(totals.correct, totals.scored)}`);
  }
  console.log(`\n${percent(summary.correct, summary.scored)} questions fully correct.`);
  if (summary.errors) console.log(`${summary.errors} question(s) not scored: Gemini failed twice. Run again later.`);
  process.exitCode = summary.correct === summary.scored && !summary.errors ? 0 : 1;
} catch (error) {
  if (!(error instanceof AccuracyCheckError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
