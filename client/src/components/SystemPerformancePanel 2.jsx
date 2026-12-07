import { useState } from 'react';

import { formatDate, plural } from '../format.js';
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

function PerformanceSummary({ summary }) {
  return (
    <>
      <dl className="performance-metrics">
        <div className="performance-metric">
          <dt>API requests</dt>
          <dd className="performance-value">{summary.requests.toLocaleString()}</dd>
        </div>
        <div className="performance-metric">
          <dt>Average latency</dt>
          <dd className="performance-value">{formatLatency(summary.avgMs)}</dd>
        </div>
        <div className="performance-metric">
          <dt>95th-percentile latency</dt>
          <dd className="performance-value">{formatLatency(summary.p95Ms)}</dd>
        </div>
        <div className={`performance-metric${summary.failures ? ' performance-metric-failed' : ''}`}>
          <dt>Server errors</dt>
          <dd className="performance-value">{summary.failures.toLocaleString()}</dd>
          <dd className="help-text">{percent.format(summary.failures / summary.requests)} returned HTTP&nbsp;5xx</dd>
        </div>
      </dl>
      <div className="performance-fallbacks">
        <strong>{plural(summary.retrievalFallbacks, 'chat retrieval fallback')}</strong>
        <p className="help-text">Replies sent after a knowledge base search failed.</p>
      </div>
    </>
  );
}

function PerformanceByArea({ areas }) {
  return (
    <div className="performance-details">
      <h3 id="performance-areas-heading">Performance by API area</h3>
      <div className="table-wrap performance-table">
        <table className="data-table" aria-labelledby="performance-areas-heading">
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col" className="num performance-area-requests">Requests</th>
              <th scope="col" className="num">Avg. latency</th>
              <th scope="col" className="num">Server errors</th>
            </tr>
          </thead>
          <tbody>
            {areas.map((row) => (
              <tr key={row.area}>
                <th scope="row">
                  {AREA_NAMES[row.area]}
                  <span className="performance-area-traffic">{plural(row.requests, 'request')}</span>
                </th>
                <td className="num performance-area-requests">{row.requests.toLocaleString()}</td>
                <td className="num">{formatLatency(row.avgMs)}</td>
                <td className={`num${row.failures ? ' performance-error-text' : ''}`}>
                  {row.failures.toLocaleString()}{' '}
                  <span className="performance-rate">({percent.format(row.failures / row.requests)})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RecentServerErrors({ failures }) {
  return (
    <div className="performance-details">
      <h3 id="performance-errors-heading">Recent server errors</h3>
      {failures.length === 0 ? (
        <p className="performance-state">No server errors in this period.</p>
      ) : (
        <div className="table-wrap performance-table">
          <table className="data-table" aria-labelledby="performance-errors-heading">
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
                  <td className="num performance-error-text">{row.status}</td>
                  <td className="num">{formatLatency(row.responseMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function SystemPerformancePanel() {
  const [days, setDays] = useState(7);
  const { data, error } = useApiGet(`/api/dashboard/performance?days=${days}`, { refreshMs: 30_000 });
  const snapshot = data?.days === days ? data : null;
  const summary = snapshot?.summary;

  return (
    <section className="card performance-panel" id="system-performance" aria-labelledby="system-performance-heading">
      <div className="card-heading">
        <div>
          <h2 id="system-performance-heading">System performance</h2>
          {snapshot && (
            <p className="help-text performance-updated">
              Updated <time dateTime={new Date(snapshot.asOf).toISOString()}>{time.format(snapshot.asOf)}</time>
            </p>
          )}
        </div>
        <label>
          Time range
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </label>
      </div>

      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {!summary && !error && <p className="performance-state" role="status">Loading performance data…</p>}
      {summary?.requests === 0 && <p className="performance-state">No API requests were recorded in this period.</p>}
      {summary?.requests > 0 && (
        <>
          <PerformanceSummary summary={summary} />
          <PerformanceByArea areas={snapshot.byArea} />
          <RecentServerErrors failures={snapshot.recentFailures} />
        </>
      )}
    </section>
  );
}
