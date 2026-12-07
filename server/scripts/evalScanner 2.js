// Run the full scam check (Gemini + knowledge base) over the labelled messages and report how it did.
// Usage: npm run eval:scan   (needs GEMINI_API_KEY in .env; uses Supabase too if it's set up)
// Waits 4 s between messages (set SCAN_EVAL_DELAY_MS) so Gemini's free-tier rate limit doesn't force fallbacks.
// The offline tests check the rules alone; this checks the whole thing, so run it after changing the prompt or rules.
import { createScanner } from '../src/services/scanner.js';
import { SCAN_MESSAGES } from '../test/fixtures/scanMessages.js';

const analyze = createScanner();
const delayMs = Number(process.env.SCAN_EVAL_DELAY_MS ?? 4000);
let correct = 0;
let usedAi = 0;

for (const [index, { name, text, scam }] of SCAN_MESSAGES.entries()) {
  if (index > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  const started = performance.now();
  const result = await analyze(text);
  const ok = scam ? result.level !== 'low' : result.level === 'low';
  if (ok) correct += 1;
  if (result.method === 'ai') usedAi += 1;
  const ms = Math.round(performance.now() - started);
  console.log(`${ok ? 'ok  ' : 'MISS'}  ${scam ? 'scam ' : 'legit'}  ${result.level.padEnd(6)} ${result.method.padEnd(5)} ${String(ms).padStart(5)} ms  ${name}`);
  if (!ok) for (const reason of result.reasons) console.log(`        - ${reason.text}`);
}

const total = SCAN_MESSAGES.length;
console.log(`\n${correct}/${total} correct (${Math.round((100 * correct) / total)}%). ${usedAi}/${total} judged by the AI; the rest fell back to the rules.`);
if (usedAi < total) console.log('Some messages fell back to the rules: check GEMINI_API_KEY and the server log above.');
process.exitCode = correct === total ? 0 : 1;
