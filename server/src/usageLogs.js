// Usage logs (Administrator stories 10 and 12): one row per chat question in the chat_logs table (see db.js),
// and the summary the dashboard shows. A row keeps who asked (a user ID, or null for a guest), when, how long
// the answer took, whether it worked (the HTTP status), and a short summary of the question. The full question
// is never stored, and the summary has card numbers, codes, email addresses and phone numbers taken out.
import { redactSensitive } from '../../shared/redact.js';
import { INTENTS } from './prompts/intents.js';

const RECENT_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const SUMMARY_LENGTH = 80;

/** A question type as the dashboard shows it, e.g. 'Scam check'; null for rows logged before types were. */
const intentLabel = (intent) => INTENTS[intent]?.label ?? null;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g;

/** A short, anonymous summary of a question: its first sentence, at most 80 characters, with personal details taken out. */
export function summarizeQuestion(question) {
  const text = redactSensitive(question)
    .replace(EMAIL, '[email removed]')
    .replace(PHONE, '[phone number removed]')
    .replace(/\s+/g, ' ')
    .trim();
  const firstSentence = text.match(/^.*?[.?!](?=\s|$)/)?.[0] ?? text;
  if (firstSentence.length <= SUMMARY_LENGTH) return firstSentence;
  // End at a space (one character more is read to see if the cut already falls on one), and never halfway
  // through a [… removed] marker.
  let cut = firstSentence.slice(0, SUMMARY_LENGTH + 1);
  if (cut.lastIndexOf(' ') > 0) cut = cut.slice(0, cut.lastIndexOf(' '));
  if (cut.lastIndexOf('[') > cut.lastIndexOf(']')) cut = cut.slice(0, cut.lastIndexOf('['));
  return `${cut.trimEnd()}…`;
}

/**
 * Record one chat question. Called from the chat route's `finally`, so it must never throw:
 * a logging problem should never turn a good answer into an error.
 *
 * @param {import('node:sqlite').DatabaseSync | undefined} db
 * @param {{ userId?: number | null, responseMs: number, httpStatus: number, question: string, intent?: string | null }} entry
 */
export function logChatQuery(db, { userId = null, responseMs, httpStatus, question, intent = null }) {
  if (!db) return;
  try {
    db.prepare(
      'INSERT INTO chat_logs (created_at, user_id, response_ms, http_status, question, intent) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(Date.now(), userId, Math.max(0, Math.round(responseMs)), httpStatus, summarizeQuestion(question), intent);
  } catch (error) {
    console.error('Could not record the chat usage log:', error.message);
  }
}

/**
 * What the dashboard shows for the last `days` days. `failures` counts questions answered with an error.
 * Rows logged before the upgrade have a null httpStatus, question and intent.
 * @returns {{ days: number,
 *   summary: { total: number, avgMs: number, failures: number },
 *   perDay: Array<{ day: string, count: number }>,
 *   perIntent: Array<{ intent: string | null, intentLabel: string | null, count: number }>,
 *   recent: Array<{ id: number, createdAt: number, userId: number | null, responseMs: number,
 *     httpStatus: number | null, question: string | null, intent: string | null, intentLabel: string | null }> }}
 */
export function getUsageLogs(db, { days = 7, now = Date.now() } = {}) {
  days = Math.min(90, Math.max(1, Number.parseInt(days, 10) || 7));
  const since = now - days * DAY_MS;
  const totals = db.prepare(`
    SELECT COUNT(*) AS total, COALESCE(AVG(response_ms), 0) AS avgMs, COUNT(CASE WHEN http_status >= 400 THEN 1 END) AS failures
    FROM chat_logs WHERE created_at BETWEEN ? AND ?
  `).get(since, now);

  const perDay = db
    .prepare(
      `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS count
       FROM chat_logs WHERE created_at BETWEEN ? AND ? GROUP BY day ORDER BY day`,
    )
    .all(since, now)
    .map((row) => ({ day: row.day, count: row.count }));

  const perIntent = db
    .prepare(
      `SELECT intent, COUNT(*) AS count
       FROM chat_logs WHERE created_at BETWEEN ? AND ? GROUP BY intent ORDER BY count DESC, intent`,
    )
    .all(since, now)
    .map((row) => ({ intent: row.intent, intentLabel: intentLabel(row.intent), count: row.count }));

  const recent = db
    .prepare(
      `SELECT id, created_at, user_id, response_ms, http_status, question, intent
       FROM chat_logs WHERE created_at BETWEEN ? AND ?
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(since, now, RECENT_LIMIT)
    .map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      userId: row.user_id,
      responseMs: row.response_ms,
      httpStatus: row.http_status,
      question: row.question,
      intent: row.intent,
      intentLabel: intentLabel(row.intent),
    }));

  return {
    days,
    summary: { total: totals.total, avgMs: Math.round(totals.avgMs), failures: totals.failures },
    perDay,
    perIntent,
    recent,
  };
}
