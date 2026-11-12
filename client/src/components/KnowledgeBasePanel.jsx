import { useCallback, useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { plural } from './AddDocumentForm.jsx';

const SOURCE_TYPES = { file: 'File', url: 'Web page' };
const STATUS_LABELS = { processed: 'Processed', failed: 'Failed', unprocessed: 'Not processed' };
const CLEAR_CONFIRMATION = 'CLEAR'; // must match server/src/routes/documents.js

/**
 * What's in the chatbot's dataset, with Administrator story 11's controls: reload or remove one document,
 * reload everything, or (Administrators only) clear everything. Developers add and edit documents on the
 * Developer Tools page.
 */
export default function KnowledgeBasePanel() {
  const { user } = useAuth();
  const canClear = user?.role === 'administrator';
  const [documents, setDocuments] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(null); // what's running: 'all', 'clear' or a document id
  const [status, setStatus] = useState(null); // { kind: 'right' | 'wrong', text, details? }
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setDocuments((await api.get('/api/documents')).documents);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  const reloadOne = (doc) =>
    run(doc.id, async () => {
      const { chunks } = await api.post(`/api/documents/${doc.id}/reload`);
      return { kind: 'right', text: `Reloaded ${doc.title} (${plural(chunks, 'passage')}).` };
    });

  const reloadAll = () =>
    run('all', async () => {
      const { results } = await api.post('/api/documents/reload');
      const failed = results.filter((r) => !r.ok);
      if (results.length === 0) return { kind: 'right', text: 'There was nothing to reload.' };
      return {
        kind: failed.length ? 'wrong' : 'right',
        text: `Reloaded ${results.length - failed.length} of ${plural(results.length, 'document')}.` +
          (failed.length ? ' These kept their old passages:' : ''),
        details: failed.map((r) => `${r.title}: ${r.error}`),
      };
    });

  const remove = (doc) => {
    if (!window.confirm(`Remove "${doc.title}" from the dataset? The chatbot will stop using it.`)) return;
    run(doc.id, async () => {
      const { chunks } = await api.delete(`/api/documents/${doc.id}`);
      return { kind: 'right', text: `Removed ${doc.title} (${plural(chunks, 'passage')}).` };
    });
  };

  function clear(event) {
    event.preventDefault();
    run('clear', async () => {
      const { documents: removed, chunks, files } = await api.post('/api/documents/clear', { confirm: confirmText });
      setConfirmingClear(false);
      setConfirmText('');
      return { kind: 'right', text: `Cleared the dataset: ${plural(removed, 'document')}, ${plural(chunks, 'passage')} and ${plural(files, 'stored file')} deleted.` };
    });
  }

  const empty = documents?.length === 0;

  return (
    <section className="card" id="knowledge-base" aria-labelledby="kb-heading">
      <div className="card-heading">
        <h2 id="kb-heading">Knowledge base</h2>
        <div className="button-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={reloadAll} disabled={busy !== null || empty}>
            {busy === 'all' ? 'Reloading…' : 'Reload all'}
          </button>
          {canClear && (
            <button
              type="button"
              className="btn btn-danger btn-small"
              onClick={() => setConfirmingClear(true)}
              disabled={busy !== null || empty || confirmingClear}
            >
              Clear…
            </button>
          )}
        </div>
      </div>
      <p className="help-text">
        <strong>Reload</strong> rebuilds a document from its original (web pages are fetched again; stored files are
        re-read) to pick up changes or fix bad data. <strong>Remove</strong>{canClear && <> and <strong>Clear</strong></>} delete
        passages for good.
      </p>

      {confirmingClear && (
        <form className="danger-zone" onSubmit={clear}>
          <p>
            <strong>This permanently deletes every document</strong> ({plural(documents?.length ?? 0, 'document')}), their
            passages and the stored files behind them. The chatbot will have no knowledge until documents are added again.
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
              {busy === 'clear' ? 'Clearing…' : 'Clear the dataset'}
            </button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => { setConfirmingClear(false); setConfirmText(''); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div aria-live="polite">
        {busy && <p className="feedback">Working… reloading large documents can take a minute.</p>}
        {status && (
          <div className={`feedback feedback-${status.kind}`} role={status.kind === 'wrong' ? 'alert' : undefined}>
            {status.text}
            {status.details?.length > 0 && <ul>{status.details.map((d) => <li key={d}>{d}</li>)}</ul>}
          </div>
        )}
      </div>

      {loadError && <p className="feedback feedback-wrong" role="alert">{loadError}</p>}
      {!documents && !loadError && <p>Loading…</p>}
      {empty && <p>The dataset is empty. Developers can add documents on the Developer Tools page.</p>}
      {documents?.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">Passages</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.source_type === 'url' && d.source_url ? <a href={d.source_url} target="_blank" rel="noreferrer">{d.title}</a> : d.title}
                    {!d.enabled && <div className="help">Switched off: the chatbot is not using it</div>}
                  </td>
                  <td>{SOURCE_TYPES[d.source_type] ?? d.source_type}</td>
                  <td>
                    {STATUS_LABELS[d.status] ?? d.status}
                    {d.processed_at && <div className="help">{new Date(d.processed_at).toLocaleString()}</div>}
                    {d.process_error && <div className="help">{d.process_error}</div>}
                  </td>
                  <td className="num">{d.chunk_count}</td>
                  <td>
                    <div className="button-row">
                      <button type="button" className="btn btn-secondary btn-small" onClick={() => reloadOne(d)} disabled={busy !== null} aria-label={`Reload ${d.title}`}>
                        {busy === d.id ? 'Working…' : 'Reload'}
                      </button>
                      <button type="button" className="btn btn-danger-outline btn-small" onClick={() => remove(d)} disabled={busy !== null} aria-label={`Remove ${d.title}`}>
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
