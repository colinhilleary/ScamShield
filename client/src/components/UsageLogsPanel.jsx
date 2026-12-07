import { useState } from 'react';

import { formatDate, formatSeconds, plural } from '../format.js';
import { useApiGet } from '../hooks.js';

/** A question type as people read it: scam_check -> scam check. */
const typeText = (intent) => intent?.replace('_', ' ') ?? '—';

// What each failed answer's HTTP status means (see the ChatError messages in server/src/services/chat.js).
const FAILURES = { 500: 'Server error', 502: 'AI error', 503: 'AI unavailable or busy', 504: 'Timed out' };

/** Whether a question was answered. Rows logged before failures were recorded have no status. */
function resultText(status) {
  if (status === null) return '—';
  if (status < 400) return 'Answered';
  return `Failed: ${FAILURES[status] ?? `error ${status}`}`;
}

/**
 * Administrator stories 10 and 12: how the chatbot is being used (questions, timestamps, response times) and how
 * often it fails. Each question is shown as a short summary with personal details removed, and people by user ID.
 */
export default function UsageLogsPanel() {
  const [days, setDays] = useState(7);
  const { data: logs, error } = useApiGet(`/api/dashboard/logs?days=${days}`);

  const summary = logs?.summary;

  return (
    <section className="card" id="usage-logs">
      <div className="card-heading">
        <h2>Usage logs</h2>
        <label>
          Show the last{' '}
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>1 day</option>
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
          </select>
        </label>
      </div>

      {error && <p className="feedback feedback-wrong">{error}</p>}
      {!logs && !error && <p>Loading…</p>}

      {summary && (
        <>
          <p className="log-summary">
            <strong>{summary.total}</strong> {summary.total === 1 ? 'question' : 'questions'} in the last {plural(logs.days, 'day')}.
            Answers took <strong>{formatSeconds(summary.avgMs)}</strong> on average, and{' '}
            <strong className={summary.failures ? 'log-failed' : undefined}>{summary.failures}</strong>{' '}
            {summary.failures === 1 ? 'answer' : 'answers'} failed.
          </p>

          {logs.perDay.length > 0 && (
            <p className="help-text">
              Per day: {logs.perDay.map((d) => `${d.day}: ${d.count}`).join(' · ')}
            </p>
          )}

          {logs.perIntent.length > 0 && (
            <p className="help-text">
              By question type: {logs.perIntent.map((d) => `${d.intent ? typeText(d.intent) : 'not recorded'}: ${d.count}`).join(' · ')}
            </p>
          )}

          {logs.recent.length === 0 ? (
            <p>No questions have been asked in this period.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <caption className="help-text">Most recent {logs.recent.length} questions</caption>
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">User ID</th>
                    <th scope="col">Question (summary)</th>
                    <th scope="col">Type</th>
                    <th scope="col">Result</th>
                    <th scope="col" className="num">Response time</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.recent.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDate(row.createdAt)}</td>
                      <td>{row.userId ?? 'Guest'}</td>
                      <td>{row.question ?? '—'}</td>
                      <td>{typeText(row.intent)}</td>
                      <td className={row.httpStatus >= 400 ? 'log-failed' : undefined}>{resultText(row.httpStatus)}</td>
                      <td className="num">{formatSeconds(row.responseMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
