import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';

const RETRIEVAL_LABELS = { connected: 'Searched', unavailable: 'Search failed', not_configured: 'Not set up' };

export default function UsageLogsPanel() {
  const [days, setDays] = useState(7);
  const [logs, setLogs] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    api
      .get(`/api/dashboard/logs?days=${days}`)
      .then((data) => !cancelled && setLogs(data))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [days]);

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
          <p>
            <strong>{summary.total}</strong> questions · average response <strong>{summary.avgMs} ms</strong> ·
            slowest 5% over <strong>{summary.p95Ms} ms</strong> · <strong>{summary.errors}</strong> errors
          </p>

          {logs.perIntent?.length > 0 && (
            <p className="help-text">
              By question type: {logs.perIntent.map((d) => `${d.intent.replace('_', ' ')}: ${d.count}`).join(' · ')}
            </p>
          )}

          {logs.perDay.length > 0 && (
            <p className="help-text">
              Per day: {logs.perDay.map((d) => `${d.day}: ${d.count}`).join(' · ')}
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
                    <th scope="col">User</th>
                    <th scope="col" className="num">Response time</th>
                    <th scope="col">Type</th>
                    <th scope="col">Result</th>
                    <th scope="col">Knowledge base</th>
                    <th scope="col" className="num">Sources</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.recent.map((row) => (
                    <tr key={row.id}>
                      <td>{new Date(row.createdAt).toLocaleString()}</td>
                      <td>{row.username ?? 'Guest'}</td>
                      <td className="num">{row.responseMs} ms</td>
                      <td>{row.intent ? row.intent.replace('_', ' ') : '—'}</td>
                      <td>{row.httpStatus < 400 ? 'Answered' : `Error (${row.httpStatus})`}</td>
                      <td>{RETRIEVAL_LABELS[row.retrievalStatus] ?? '—'}</td>
                      <td className="num">{row.sourceCount}</td>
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