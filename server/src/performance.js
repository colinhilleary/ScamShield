import { createHash } from 'node:crypto';

import { check, getClient, isConfigured } from './supabase/client.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const IMPORT_BATCH_SIZE = 500;
const TABLE = 'scamshield_api_performance';
const API_AREAS = new Set(['auth', 'chat', 'scan', 'quiz', 'dev', 'dashboard', 'documents', 'sources']);
const asIsoDate = (ms) => new Date(ms).toISOString();

export function createPerformanceStore({ db = getClient, isEnabled = isConfigured } = {}) {
  const table = () => db().from(TABLE);
  let nextCleanupAt = 0;

  async function record(sample) {
    if (!isEnabled()) return;
    check(await table().insert(sample), 'record API performance');
    const now = Date.now();
    if (now >= nextCleanupAt) {
      nextCleanupAt = now + CLEANUP_INTERVAL_MS;
      check(await table().delete().lt('completed_at', asIsoDate(now - RETENTION_DAYS * DAY_MS)), 'prune old API measurements');
    }
  }

  async function summarize({ days = 7, now = Date.now() } = {}) {
    days = Math.min(RETENTION_DAYS, Math.max(1, Number.parseInt(days, 10) || 7));
    const metrics = check(await db().rpc('scamshield_performance_summary', {
      p_since: asIsoDate(now - days * DAY_MS),
      p_as_of: asIsoDate(now),
    }), 'load API performance');
    return { days, asOf: now, ...metrics };
  }

  /** Copy previous SQLite measurements in batches. The hash makes restarts safe after a partial import. */
  async function importLegacy(sqlite, now = Date.now()) {
    if (!sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'api_performance'").get()) return;
    const select = sqlite.prepare(`
      SELECT id, completed_at, area, response_ms, http_status, retrieval_unavailable
      FROM api_performance WHERE id > ? AND completed_at BETWEEN ? AND ?
      ORDER BY id LIMIT ?
    `);

    let cursor = 0;
    for (;;) {
      const rows = select.all(cursor, now - RETENTION_DAYS * DAY_MS, now, IMPORT_BATCH_SIZE);
      if (rows.length === 0) return;
      const samples = rows.map(({ id, completed_at, ...sample }) => ({
        ...sample,
        completed_at: asIsoDate(completed_at),
        retrieval_unavailable: Boolean(sample.retrieval_unavailable),
        legacy_key: createHash('sha256').update(JSON.stringify([id, completed_at, sample])).digest('hex'),
      }));
      check(await table().upsert(samples, { onConflict: 'legacy_key', ignoreDuplicates: true }), 'import earlier API measurements');
      cursor = rows.at(-1).id;
    }
  }

  return { record, summarize, importLegacy };
}

/** Record completed API responses without saving request content or identifiers. */
export function monitorApiRequests(store) {
  let nextWarningAt = 0;
  return (req, res, next) => {
    const path = req.path.toLowerCase();
    // Refreshing the dashboard's metrics should not count as application traffic.
    if (path === '/dashboard/performance' || path === '/dashboard/performance/') return next();

    const area = path.split('/', 3)[1];
    const startedAt = performance.now();
    res.once('finish', () => {
      store.record({
        completed_at: asIsoDate(Date.now()),
        area: API_AREAS.has(area) ? area : 'other',
        response_ms: Math.round(performance.now() - startedAt),
        http_status: res.statusCode,
        retrieval_unavailable: res.locals.retrievalUnavailable === true,
      }).catch((error) => {
        const now = Date.now();
        if (now >= nextWarningAt) {
          nextWarningAt = now + 60_000;
          console.error('Could not record API performance:', error.message);
        }
      });
    });
    next();
  };
}
