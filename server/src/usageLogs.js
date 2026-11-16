// Usage logs (Administrator story 12): one row per chat question in the chat_logs table (see db.js),
// and the summary the dashboard shows. Only the length of a question is stored, never its text.

const RECENT_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Record one chat question. Called from the chat route's `finally`, so it must never throw:
 * a logging problem should never turn a good answer into an error.
 *
 * @param {import('node:sqlite').DatabaseSync | undefined} db
 * @param {{ userId: number | null, responseMs: number, httpStatus: number, retrievalStatus: string | null,
 *   sourceCount: number, messageLength: number }} entry
 */
export function logChatQuery(db, { userId = null, responseMs, httpStatus, retrievalStatus = null, sourceCount = 0, messageLength }) {
  if (!db) return;
  try {
    db.prepare(
      `INSERT INTO chat_logs (created_at, user_id, response_ms, http_status, retrieval_status, source_count, message_length)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(Date.now(), userId, Math.max(0, Math.round(responseMs)), httpStatus, retrievalStatus, sourceCount, messageLength);
  } catch (error) {
    console.error('Could not record the chat usage log:', error.message);
  }
}

/** The value below which `fraction` of the sorted numbers fall (nearest-rank method). */
function percentile(sorted, fraction) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

/**
 * What the dashboard shows for the last `days` days.
 * @returns {{ days: number,
 *   summary: { total: number, avgMs: number, p95Ms: number, errors: number },
 *   perDay: Array<{ day: string, count: number }>,
 *   recent: Array<{ id: number, createdAt: number, username: string | null, responseMs: number,
 *     httpStatus: number, retrievalStatus: string | null, sourceCount: number }> }}
 */
export function getUsageLogs(db, { days = 7, now = Date.now() } = {}) {
  const since = now - days * DAY_MS;

  const times = db
    .prepare('SELECT response_ms AS ms FROM chat_logs WHERE created_at >= ? ORDER BY response_ms')
    .all(since)
    .map((row) => row.ms);
  const { errors } = db
    .prepare('SELECT COUNT(*) AS errors FROM chat_logs WHERE created_at >= ? AND http_status >= 400')
    .get(since);

  const perDay = db
    .prepare(
      `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS count
       FROM chat_logs WHERE created_at >= ? GROUP BY day ORDER BY day`,
    )
    .all(since)
    .map((row) => ({ day: row.day, count: row.count }));

  const recent = db
    .prepare(
      `SELECT l.id, l.created_at, u.username, l.response_ms, l.http_status, l.retrieval_status, l.source_count
       FROM chat_logs l LEFT JOIN users u ON u.id = l.user_id
       WHERE l.created_at >= ? ORDER BY l.created_at DESC, l.id DESC LIMIT ?`,
    )
    .all(since, RECENT_LIMIT)
    .map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      username: row.username ?? null,
      responseMs: row.response_ms,
      httpStatus: row.http_status,
      retrievalStatus: row.retrieval_status,
      sourceCount: row.source_count,
    }));

  return {
    days,
    summary: {
      total: times.length,
      avgMs: times.length ? Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length) : 0,
      p95Ms: percentile(times, 0.95),
      errors,
    },
    perDay,
    recent,
  };
}
