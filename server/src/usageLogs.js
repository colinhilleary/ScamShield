const DAY_MS = 24 * 60 * 60 * 1000;

export function logChatQuery(db, { userId = null, responseMs, httpStatus, retrievalStatus = null, intent = null, sourceCount = 0, messageLength }) {
  if (!db) return;
  try {
    db.prepare(
      `INSERT INTO chat_logs (created_at, user_id, response_ms, http_status, retrieval_status, intent, source_count, message_length)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(Date.now(), userId, Math.round(responseMs), httpStatus, retrievalStatus, intent, sourceCount, messageLength);
  } catch (error) {
    console.error('Could not write the chat usage log:', error.message);
  }
}

export function getUsageLogs(db, { days = 7, limit = 50 } = {}) {
  const since = Date.now() - days * DAY_MS;

  const summary = db.prepare(
    `SELECT COUNT(*) AS total,
            COALESCE(ROUND(AVG(response_ms)), 0) AS avgMs,
            COALESCE(MAX(response_ms), 0) AS maxMs,
            COALESCE(SUM(http_status >= 400), 0) AS errors
     FROM chat_logs WHERE created_at >= ?`,
  ).get(since);

  const times = db.prepare('SELECT response_ms FROM chat_logs WHERE created_at >= ? ORDER BY response_ms')
    .all(since).map((row) => row.response_ms);
  summary.p95Ms = times.length ? times[Math.min(times.length - 1, Math.floor(0.95 * times.length))] : 0;

  const perDay = db.prepare(
    `SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS count
     FROM chat_logs WHERE created_at >= ? GROUP BY day ORDER BY day`,
  ).all(since);

  const recent = db.prepare(
    `SELECT chat_logs.id, chat_logs.created_at AS createdAt, users.username, chat_logs.response_ms AS responseMs,
            chat_logs.http_status AS httpStatus, chat_logs.retrieval_status AS retrievalStatus,
            chat_logs.intent, chat_logs.source_count AS sourceCount
     FROM chat_logs LEFT JOIN users ON users.id = chat_logs.user_id
     WHERE chat_logs.created_at >= ? ORDER BY chat_logs.created_at DESC, chat_logs.id DESC LIMIT ?`,
  ).all(since, limit);

  const perIntent = db.prepare(
    `SELECT COALESCE(intent, 'unknown') AS intent, COUNT(*) AS count
     FROM chat_logs WHERE created_at >= ? GROUP BY intent ORDER BY count DESC`,
  ).all(since);

  return { days, summary, perDay, perIntent, recent };
}