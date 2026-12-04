/**
 * Scam-likelihood check (End User story 13).
 *
 * 1. Plain-code checks run on every message: phrase rules (scan/rules.js) and link and phone checks (scan/links.js).
 * 2. Card numbers, ID numbers and codes are removed (shared/redact.js) before anything leaves the server.
 * 3. The knowledge base is searched for passages like the message, and Gemini judges it with them (scan/judge.js).
 * 4. The answer can't be lower than the rules' floor: Gemini can't call a gift-card demand low risk. If Gemini is
 *    unavailable, the rules alone decide, and the result says so (method: 'rules').
 */
import { createRetriever, numberSources } from './ragPipeline.js';
import { createGeminiJudge, LEVELS } from './scan/judge.js';
import { findLinkSignals } from './scan/links.js';
import { redactSensitive } from '../../../shared/redact.js';
import { findRuleSignals } from './scan/rules.js';

export const LEVEL_LABELS = {
  high: 'Very likely a scam',
  medium: 'Possibly a scam. Be careful',
  low: 'No obvious warning signs found',
};
const WEIGHTS = { strong: 2, weak: 1, info: 0 };

const higher = (a, b) => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b);

/** The level from plain-code signals alone: a strong sign with anything else, or four weak signs, is high. */
export function ruleLevel(signals) {
  const score = signals.reduce((sum, signal) => sum + WEIGHTS[signal.strength], 0);
  const strong = signals.some((signal) => signal.strength === 'strong');
  if ((strong && score >= 3) || score >= 4) return 'high';
  return score > 0 ? 'medium' : 'low';
}

/** The least the result can be, whatever the AI says. Weak signs alone (an "urgent" reminder) set no floor. */
function ruleFloor(signals) {
  return signals.some((signal) => signal.strength === 'strong') ? ruleLevel(signals) : 'low';
}

/** Where a quote from the AI sits in the original message, or null if it isn't there word for word. */
function locate(text, quote) {
  if (!quote) return null;
  const start = text.toLowerCase().indexOf(quote.toLowerCase());
  return start === -1 ? null : { start, end: start + quote.length };
}

const overlaps = (a, b) => a && b && a.start < b.end && b.start < a.end;

/** Turn reasons (each with an optional span) into the response: reasons, plus non-overlapping highlights. */
function present(items) {
  const reasons = items.map(({ text, quote, sources = [] }) => ({ text, quote: quote || '', sources }));
  const highlights = [];
  items.forEach((item, index) => {
    if (item.span && !highlights.some((mark) => overlaps(mark, item.span))) {
      highlights.push({ start: item.span.start, end: item.span.end, reason: index });
    }
  });
  return { reasons, highlights: highlights.sort((a, b) => a.start - b.start) };
}

const asItem = (signal) => ({ text: signal.reason, quote: signal.quote, span: { start: signal.start, end: signal.end } });

/**
 * Build the check. The defaults use Gemini and the real knowledge base; pass `judge: null` to use the rules only.
 * @returns {(text: string) => Promise<{ level: string, label: string, summary: string, method: 'ai' | 'rules',
 *   reasons: { text: string, quote: string, sources: number[] }[], highlights: { start: number, end: number, reason: number }[],
 *   sources: object[] }>}
 */
export function createScanner({ judge = createGeminiJudge(), retrieve = createRetriever() } = {}) {
  return async function analyzeText(text) {
    const ruleSignals = findRuleSignals(text);
    const linkSignals = findLinkSignals(text);
    const allSignals = [...ruleSignals, ...linkSignals];

    const rulesOnly = (summary = '') => ({
      level: ruleLevel(allSignals),
      label: LEVEL_LABELS[ruleLevel(allSignals)],
      summary,
      method: 'rules',
      sources: [],
      ...present([...allSignals].sort((a, b) => a.start - b.start).map(asItem)),
    });
    if (!judge) return rulesOnly();

    try {
      const redacted = redactSensitive(text);
      const context = await retrieve(redacted);
      const { passages, sources } = numberSources(context.passages);
      const verdict = await judge({ text: redacted, passages, linkFindings: linkSignals.map((signal) => signal.reason) });

      const known = new Set(sources.map((source) => source.number));
      const linkSpans = linkSignals.map((signal) => ({ start: signal.start, end: signal.end }));
      const aiItems = verdict.reasons
        .map((item) => ({ text: item.reason, quote: item.quote, sources: (item.sources ?? []).filter((n) => known.has(n)), span: locate(text, item.quote) }))
        // The link check explains a link more exactly than the AI can, so it replaces the AI's reason about the same link.
        .filter((item) => !linkSpans.some((span) => overlaps(span, item.span)));

      const level = higher(verdict.level, ruleFloor(allSignals));
      return {
        level,
        label: LEVEL_LABELS[level],
        summary: verdict.summary,
        method: 'ai',
        sources,
        ...present([...aiItems, ...linkSignals.map(asItem)]),
      };
    } catch (error) {
      console.error('Scam check fell back to the rules:', error.message);
      return rulesOnly();
    }
  };
}
