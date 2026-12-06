import { useState } from 'react';

import { MAX_DOCUMENT_NOTES } from '../../../shared/datasetLimits.js';
import { api, errorMessage } from '../api.js';
import { cleaningSummary } from '../cleaning.js';
import { formatDate, plural } from '../format.js';
import { useDatasetFile } from '../hooks.js';
import DocumentTitle from './DocumentTitle.jsx';
import FormField from './FormField.jsx';

/** The settings of a document that can be edited, as the API wants them back. */
const editable = (doc) => ({ title: doc.title, source_url: doc.source_url, category: doc.category, description: doc.description });

function statusText(doc) {
  if (doc.status === 'failed') {
    return `Failed: ${doc.process_error}${doc.chunk_count ? ` Its earlier ${plural(doc.chunk_count, 'passage')} are still in use.` : ''}`;
  }
  if (doc.status === 'processed') return `Processed: ${plural(doc.chunk_count, 'passage')} · ${formatDate(doc.processed_at)}`;
  return 'Not processed yet';
}

/**
 * One document in the dataset, with everything a developer can do to it.
 *
 * @param {object} props
 * @param {object} props.document  a document as returned by GET /api/documents
 * @param {(document: object) => void} props.onUpdated  show the document as the server returned it after a change
 * @param {(id: number) => void} props.onRemoved  take the removed document out of the list
 * @param {() => void} props.onConflict  someone else changed the document: reload the list to show their version
 */
export default function DocumentCard({ document: doc, onUpdated, onRemoved, onConflict }) {
  const [busy, setBusy] = useState(null); // 'toggle' | 'save' | 'replace' | 'reload' | 'remove'
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(editable(doc));
  const [message, setMessage] = useState(null); // { kind: 'right' | 'wrong', text }
  const replacement = useDatasetFile((text) => setMessage(text ? { kind: 'wrong', text } : null));

  const base = `/api/documents/${doc.id}`;
  const isFile = doc.source_type === 'file';

  /**
   * Run an action and show its outcome on the card (`successText` turns the server's answer into the message).
   * `after` gets the answer too; by default it shows the document the server sent back.
   */
  async function run(what, action, successText, after = (result) => onUpdated(result.document)) {
    setBusy(what);
    setMessage(null);
    try {
      const result = await action();
      if (successText) setMessage({ kind: 'right', text: successText(result) });
      after(result);
      return true;
    } catch (e) {
      setMessage({ kind: 'wrong', text: errorMessage(e) });
      if (e.status === 409) onConflict(); // someone else changed it: show the current version
      return false;
    } finally {
      setBusy(null);
    }
  }

  const toggle = () =>
    run(
      'toggle',
      () => api.patch(base, { ...editable(doc), enabled: !doc.enabled, revision: doc.revision }),
      () => (doc.enabled ? 'Switched off: the chatbot will stop using this document.' : 'Switched on: the chatbot can use this document again.'),
    );

  async function save(event) {
    event.preventDefault();
    const saved = await run('save', () => api.patch(base, { ...form, enabled: doc.enabled, revision: doc.revision }), () => 'Saved.');
    if (saved) setEditing(false);
  }

  function startEditing() {
    setForm(editable(doc));
    setMessage(null);
    setEditing(true);
  }

  async function replaceFile(event) {
    event.preventDefault();
    if (!replacement.file) return setMessage({ kind: 'wrong', text: 'Choose a file first.' });
    const data = new FormData();
    data.append('file', replacement.file);
    data.append('revision', String(doc.revision));
    const replaced = await run('replace', () => api.upload(`${base}/file`, data),
      ({ chunks, cleaning }) => `Replaced the file and rebuilt ${plural(chunks, 'passage')}. ${cleaningSummary(cleaning)}`);
    if (replaced) replacement.clear();
  }

  /** value + onChange for one field of the edit form. */
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })) });

  const reload = () => run('reload', () => api.post(`${base}/reload`),
    ({ chunks, cleaning }) => `Reloaded (${plural(chunks, 'passage')}). ${cleaningSummary(cleaning)}`);

  function remove() {
    if (!window.confirm(`Remove "${doc.title}" from the dataset? The chatbot will stop using it, and its stored file and passages are deleted.`)) return;
    // The card leaves the list, so there is no message to show on it.
    run('remove', () => api.delete(base), null, () => onRemoved(doc.id));
  }

  const disabled = busy !== null;

  return (
    <li className="card">
      <div className="dataset-heading">
        <h3><DocumentTitle document={doc} /></h3>
        <label className="document-status choice" title="Whether the chatbot may use this document">
          <input type="checkbox" checked={doc.enabled} disabled={disabled} onChange={toggle} aria-label={`Let the chatbot use ${doc.title}`} />
          {doc.enabled ? 'Used by the chatbot' : 'Switched off'}
        </label>
      </div>
      <p className="document-meta">
        {isFile ? 'File' : 'Web page'} · {doc.category && <>{doc.category} · </>}Revision {doc.revision} · Updated {formatDate(doc.updated_at)}
      </p>
      {doc.description && <p>{doc.description}</p>}
      <p className={`document-process document-process-${doc.status}`}>{statusText(doc)}</p>
      {isFile && doc.storage_path && (
        <p>
          <a href={`${base}/file`}>Download {doc.original_filename}</a> · File version {doc.file_version}
        </p>
      )}
      {isFile && !doc.storage_path && <p className="document-meta">No original file is stored, so this document can't be reloaded. Replace the file to fix that.</p>}
      {isFile && doc.source_url && <p><a href={doc.source_url} target="_blank" rel="noopener noreferrer">Original source</a></p>}

      <div aria-live="polite">
        {busy && <p className="feedback">Working… reading and storing a large document can take a minute.</p>}
        {message && <p className={`feedback feedback-${message.kind}`} role={message.kind === 'wrong' ? 'alert' : 'status'}>{message.text}</p>}
      </div>

      {editing ? (
        <form className="inline-form" onSubmit={save}>
          <fieldset className="dataset-fields" disabled={disabled}>
            <legend className="sr-only">Edit {doc.title}</legend>
            <FormField id={`title-${doc.id}`} type="text" label="Title" required maxLength={200} {...bind('title')} />
            <FormField id={`url-${doc.id}`} type="url" label={isFile ? 'Original source address (optional)' : 'Web page address'} maxLength={2000}
              required={!isFile} help={isFile ? 'For attribution only: a link is shown, nothing is fetched.' : 'Reload fetches this address again.'}
              {...bind('source_url')} />
            <FormField id={`category-${doc.id}`} type="text" label="Category (optional)" maxLength={80} {...bind('category')} />
            <div className="field">
              <label htmlFor={`notes-${doc.id}`}>Notes (optional)</label>
              <textarea id={`notes-${doc.id}`} maxLength={MAX_DOCUMENT_NOTES} rows={3} {...bind('description')} />
            </div>
            <div className="button-row">
              <button type="submit" className="btn btn-small">{busy === 'save' ? 'Saving…' : 'Save'}</button>
              <button type="button" className="btn btn-secondary btn-small" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </fieldset>
        </form>
      ) : (
        <div className="button-row">
          <button type="button" className="btn btn-secondary btn-small" disabled={disabled} onClick={startEditing} aria-label={`Edit ${doc.title}`}>Edit</button>
          <button type="button" className="btn btn-secondary btn-small" disabled={disabled} onClick={reload} aria-label={`Reload ${doc.title}`}>
            {busy === 'reload' ? 'Reloading…' : 'Reload'}
          </button>
          <button type="button" className="btn btn-danger-outline btn-small" disabled={disabled} onClick={remove} aria-label={`Remove ${doc.title}`}>
            {busy === 'remove' ? 'Removing…' : 'Remove'}
          </button>
        </div>
      )}

      {isFile && !editing && (
        <form className="inline-form" onSubmit={replaceFile}>
          <label htmlFor={`replace-${doc.id}`}>Replace the file</label>
          <div className="button-row">
            <input key={replacement.inputKey} id={`replace-${doc.id}`} disabled={disabled} {...replacement.inputProps} />
            <button type="submit" className="btn btn-secondary btn-small" disabled={disabled || !replacement.file}>
              {busy === 'replace' ? 'Replacing…' : 'Replace and reload'}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
