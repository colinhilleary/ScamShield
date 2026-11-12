import { useCallback, useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';

const SOURCE_TYPES = { file_upload: 'File upload', web_scrape: 'Web page' };
const CLEAR_CONFIRMATION = 'CLEAR'; // must match server/src/routes/knowledge.js

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * What's in the chatbot's knowledge base, with Administrator story 11's controls:
 * reload or remove one source, reload everything, or clear everything.
 * Used on the Admin Dashboard and the developers' Add Knowledge page.
 *
 * @param {object} props
 * @param {number} [props.refreshSignal]  change it to reload the list (e.g. after adding a source)
 */
export default function KnowledgeBasePanel({ refreshSignal = 0 }) {
  const [sources, setSources] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null); // what's running: 'all', 'clear' or a sourceKey
  const [status, setStatus] = useState(null); // { kind: 'right' | 'wrong', text, details? }
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setSources((await api.get('/api/knowledge/sources')).sources);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  async function run(what, action) {
    setBusy(what);
    setStatus(null);
    try {
      setStatus(await action());
    } catch (e) {
      setStatus({ kind: 'wrong', text: errorMessage(e) });
    } finally {
      setBusy(null);
      load();
    }
  }

  const reload = (source) =>
    run(source ? source.sourceKey : 'all', async () => {
      const { results } = await api.post('/api/knowledge/reload', source ? { sourceKey: source.sourceKey } : {});
      const failed = results.filter((r) => !r.ok);
      if (results.length === 0) return { kind: 'right', text: 'There was nothing to reload.' };
      if (source) return { kind: 'right', text: `Reloaded ${source.source} (${plural(results[0].chunks, 'passage')}).` };
      return {
        kind: failed.length ? 'wrong' : 'right',
        text: `Reloaded ${results.length - failed.length} of ${plural(results.length, 'source')}.` +
          (failed.length ? ' These kept their old passages:' : ''),
        details: failed.map((r) => `${r.source}: ${r.error}`),
      };
    });

  const remove = (source) => {
    if (!window.confirm(`Remove "${source.source}" from the knowledge base? The chatbot will stop using it.`)) return;
    run(source.sourceKey, async () => {
      const { chunks } = await api.post('/api/knowledge/remove', { sourceKey: source.sourceKey });
      return { kind: 'right', text: `Removed ${source.source} (${plural(chunks, 'passage')}).` };
    });
  };

  function clear(event) {
    event.preventDefault();
    run('clear', async () => {
      const { chunks, files } = await api.post('/api/knowledge/clear', { confirm: confirmText });
      setConfirmingClear(false);
      setConfirmText('');
      return { kind: 'right', text: `Cleared the knowledge base: ${plural(chunks, 'passage')} and ${plural(files, 'saved file')} deleted.` };
    });
  }

  const empty = sources?.length === 0;

  return (
    <section className="card" id="knowledge-base" aria-labelledby="kb-heading">
      <div className="card-heading">
        <h2 id="kb-heading">Knowledge base</h2>
        <div className="button-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => reload(null)} disabled={busy !== null || empty}>
            {busy === 'all' ? 'Reloading…' : 'Reload all'}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-small"
            onClick={() => setConfirmingClear(true)}
            disabled={busy !== null || empty || confirmingClear}
          >
            Clear…
          </button>
        </div>
      </div>
      <p className="help-text">
        <strong>Reload</strong> rebuilds a source from its original (web pages are fetched again; uploaded files are
        re-read) to pick up changes or fix bad data. <strong>Remove</strong> and <strong>Clear</strong> delete
        passages for good.
      </p>

      {confirmingClear && (
        <form className="danger-zone" onSubmit={clear}>
          <p>
            <strong>This permanently deletes every source</strong> ({plural(sources?.length ?? 0, 'source')}) and the
            saved files behind them. The chatbot will have no knowledge until sources are added again.
          </p>
          <label htmlFor="clear-confirm" className="field-label">Type {CLEAR_CONFIRMATION} to confirm</label>
          <input
            id="clear-confirm"
            type="text"
            autoComplete="off"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
          />
          <div className="button-row">
            <button type="submit" className="btn btn-danger btn-small" disabled={confirmText !== CLEAR_CONFIRMATION || busy !== null}>
              {busy === 'clear' ? 'Clearing…' : 'Clear knowledge base'}
            </button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => { setConfirmingClear(false); setConfirmText(''); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div aria-live="polite">
        {busy && <p className="feedback">Working… reloading large sources can take a minute.</p>}
        {status && (
          <div className={`feedback feedback-${status.kind}`} role={status.kind === 'wrong' ? 'alert' : undefined}>
            {status.text}
            {status.details?.length > 0 && <ul>{status.details.map((d) => <li key={d}>{d}</li>)}</ul>}
          </div>
        )}
      </div>

      {loadError && <p className="feedback feedback-wrong" role="alert">{loadError}</p>}
      {!sources && !loadError && <p>Loading…</p>}
      {empty && <p>The knowledge base is empty. Developers can add sources on the Add Knowledge page.</p>}
      {sources?.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Type</th>
                <th scope="col" className="num">Passages</th>
                <th scope="col">Added</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.sourceKey}>
                  <td>
                    {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.source}</a> : s.source}
                    {s.fileName && s.fileName !== s.source && <div className="help">{s.fileName}</div>}
                  </td>
                  <td>{SOURCE_TYPES[s.sourceType] ?? s.sourceType}</td>
                  <td className="num">{s.chunks}</td>
                  <td>{s.ingestedAt ? new Date(s.ingestedAt).toLocaleString() : '—'}</td>
                  <td>
                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => reload(s)}
                        disabled={busy !== null}
                        aria-label={`Reload ${s.source}`}
                      >
                        {busy === s.sourceKey ? 'Working…' : 'Reload'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-small"
                        onClick={() => remove(s)}
                        disabled={busy !== null}
                        aria-label={`Remove ${s.source}`}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
