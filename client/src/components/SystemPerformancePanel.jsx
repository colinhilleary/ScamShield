import { useState } from 'react';

import { formatDate } from '../format.js';
import { useApiGet } from '../hooks.js';

const AREA_NAMES = {
  auth: 'Accounts',
  chat: 'Chat',
  scan: 'Message scanner',
  quiz: 'Quiz',
  dev: 'Developer tools',
  dashboard: 'Admin dashboard',
  documents: 'Knowledge base',
  sources: 'Source downloads',
  other: 'Other API requests',
};

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

function formatLatency(ms) {
  return ms === null ? '—' : `${ms.toLocaleString()} ms`;
}

function PerformanceByArea({ areas }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <caption className="help-text">Performance by API area</caption>
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col" className="num">Requests</th>
            <th scope="col" className="num">Avg. latency</th>
            <th scope="col" className="num">Server errors</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((row) => (
            <tr key={row.area}>
              <th scope="row">{AREA_NAMES[row.area]}</th>
              <td className="num">{row.requests.toLocaleString()}</td>
              <td className="num">{formatLatency(row.avgMs)}</td>
              <td className="num">{row.failures.toLocaleString()} ({percent.format(row.failures / row.requests)})</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecentServerErrors({ failures }) {
  if (failures.length === 0) return <p>No server errors in this period.</p>;

  return (
    <div className="table-wrap">
      <table className="data-table">
        <caption className="help-text">Most recent {failures.length} server {failures.length === 1 ? 'error' : 'errors'}</caption>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Area</th>
            <th scope="col" className="num">HTTP status</th>
            <th scope="col" className="num">Latency</th>
          </tr>
        </thead>
        <tbody>
          {failures.map((row) => (
            <tr key={row.id}>
              <td>{formatDate(row.completedAt)}</td>
              <td>{AREA_NAMES[row.area]}</td>
              <td className="num">{row.status}</td>
              <td className="num">{formatLatency(row.responseMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SystemPerformancePanel() {
  const [days, setDays] = useState(7);
  const { data, error } = useApiGet(`/api/dashboard/performance?days=${days}`, { refreshMs: 30_000 });
  const snapshot = data?.days === days ? data : null;
  const summary = snapshot?.summary;

  return (
    <section className="card" id="system-performance" aria-labelledby="system-performance-heading">
      <div className="card-heading">
        <h2 id="system-performance-heading">System performance</h2>
        <label>
          Show the last{' '}
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>24 hours</option>
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
          </select>
        </label>
      </div>

      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {!summary && !error && <p role="status">Loading performance data…</p>}
      {summary && (
        <>
          <p className="help-text">
            Updated <time dateTime={new Date(snapshot.asOf).toISOString()}>{time.format(snapshot.asOf)}</time>. Refreshes every 30 seconds.
          </p>
          {summary.requests === 0 ? (
            <p>No API requests were recorded in this period.</p>
          ) : (
            <>
              <div className="stat-row">
                <p className="stat"><strong>{summary.requests.toLocaleString()}</strong><span>API requests</span></p>
                <p className="stat"><strong>{formatLatency(summary.avgMs)}</strong><span>Average latency</span></p>
                <p className="stat"><strong>{formatLatency(summary.p95Ms)}</strong><span>95th-percentile latency</span></p>
                <p className="stat">
                  <strong>{summary.failures.toLocaleString()} ({percent.format(summary.failures / summary.requests)})</strong>
                  <span>Server errors</span>
                </p>
                <p className="stat"><strong>{summary.retrievalFallbacks.toLocaleString()}</strong><span>Chat retrieval fallbacks</span></p>
              </div>
              <p className="help-text">
                Server errors are HTTP 5xx responses. Chat retrieval fallbacks are replies sent after a knowledge base search failed.
              </p>
              <PerformanceByArea areas={snapshot.byArea} />
              <RecentServerErrors failures={snapshot.recentFailures} />
            </>
          )}
        </>
      )}
    </section>
  );
}
