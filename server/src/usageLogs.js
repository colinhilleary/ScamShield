// One row per chat question: timestamp, response time and optional user ID.

const RECENT_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Record one chat question. Called from the chat route's `finally`, so it must never throw:
 * a logging problem should never turn a good answer into an error.
 *
 * @param {import('node:sqlite').DatabaseSync | undefined} db
 * @param {{ userId?: number | null, responseMs: number }} entry
 */
export function logChatQuery(db, { userId = null, responseMs }) {
  if (!db) return;
  try {
    db.prepare(
      'INSERT INTO chat_logs (created_at, user_id, response_ms) VALUES (?, ?, ?)',
    ).run(Date.now(), userId, Math.max(0, Math.round(responseMs)));
  } catch (error) {
    console.error('Could not record the chat usage log:', error.message);
  }
}

/**
 * What the dashboard shows for the last `days` days.
 * @returns {{ days: number,
 *   summary: { total: number, avgMs: number },
 *   perDay: Array<{ day: string, count: number }>,
 *   recent: Array<{ id: number, createdAt: number, userId: number | null, responseMs: number }> }}
 */
export function getUsageLogs(db, { days = 7, now = Date.now() } = {}) {
  days = Math.min(90, Math.max(1, Number.parseInt(days, 10) || 7));
  const since = now - days * DAY_MS;
  const totals = db.prepare(`
    SELECT COUNT(*) AS total, COALESCE(AVG(response_ms), 0) AS avgMs
    FROM chat_logs WHERE created_at BETWEEN ? AND ?
  `).get(since, now);

  const perDay = db
    .prepare(
      `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS count
       FROM chat_logs WHERE created_at BETWEEN ? AND ? GROUP BY day ORDER BY day`,
    )
    .all(since, now)
    .map((row) => ({ day: row.day, count: row.count }));

  const recent = db
    .prepare(
      `SELECT id, created_at, user_id, response_ms
       FROM chat_logs WHERE created_at BETWEEN ? AND ?
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(since, now, RECENT_LIMIT)
    .map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      userId: row.user_id,
      responseMs: row.response_ms,
    }));

  return {
    days,
    summary: {
      total: totals.total,
      avgMs: Math.round(totals.avgMs),
    },
    perDay,
    recent,
  };
}
