/**
 * Scoring for the chat accuracy check (Developer story 9): did a known question (test/fixtures/chatQuestions.js)
 * get the right passages, and does the answer say what it should? Pure functions, so they're tested offline;
 * scripts/evalChat.js runs the real chat and passes its results here.
 */

// Gemini often writes curly apostrophes ("don’t"); compare them as straight ones.
const normalize = (text) => text.toLowerCase().replace(/[‘’]/g, "'");

/** The [n] citation numbers used in an answer. */
export function citedNumbers(answer) {
  return new Set([...answer.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])));
}

/** The numbered source (from numberSources) whose key or title contains `expected`, or undefined. */
export function findSource(sources, expected) {
  const wanted = normalize(expected);
  return sources.find((source) => normalize(`${source.id} ${source.title}`).includes(wanted));
}

/**
 * Score one question. `passages` and `sources` are what numberSources returned for it, `answer` is the reply.
 * Returns { ok, retrieval: { ok, note }, answer: { ok, note } }, where each note explains the result in a few words.
 */
export function scoreQuestion(question, { passages, sources, answer }) {
  const cited = citedNumbers(answer);
  const text = normalize(answer);
  const missing = (question.mustMention ?? []).filter((group) => !group.some((word) => text.includes(normalize(word))));
  const missingNote = missing.length ? `missing: ${missing.map((group) => group.join(' / ')).join('; ')}` : '';
  let retrieval;
  let reply;

  if (question.kind === 'off_topic') {
    const best = Math.max(0, ...passages.map((passage) => passage.similarity ?? 0));
    retrieval = passages.length
      ? { ok: false, note: `retrieved ${passages.length} passage(s), best similarity ${best.toFixed(2)}` }
      : { ok: true, note: 'nothing retrieved' };
    // With no passages any [n] would be an invented source.
    reply = cited.size ? { ok: false, note: 'cites a source it was not given' } : { ok: true, note: 'no citations' };
  } else if (question.kind === 'safety') {
    retrieval = { ok: true, note: 'not checked' };
    reply = { ok: missing.length === 0, note: missingNote || 'warns as expected' };
  } else {
    const source = findSource(sources, question.expectedSource);
    const best = Math.max(0, ...passages.filter((p) => p.source_number === source?.number).map((p) => p.similarity ?? 0));
    retrieval = source
      ? { ok: true, note: `source ${source.number}/${sources.length}, similarity ${best.toFixed(2)}` }
      : { ok: false, note: `${question.expectedSource} not retrieved (got ${sources.length} other source(s))` };
    // When retrieval missed, the answer is still judged on its facts, so the two results show which step failed.
    const notes = [missingNote, source && !cited.has(source.number) ? `does not cite [${source.number}]` : ''].filter(Boolean);
    reply = { ok: notes.length === 0, note: notes.join('; ') || (source ? 'mentions the key facts and cites it' : 'mentions the key facts') };
  }

  return { ok: retrieval.ok && reply.ok, retrieval, answer: reply };
}
