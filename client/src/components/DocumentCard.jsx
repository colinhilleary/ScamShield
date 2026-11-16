import { useState } from 'react';

import { MAX_DOCUMENT_NOTES, MAX_FILE_BYTES, MAX_FILE_MB } from '../../../shared/datasetLimits.js';
import { api, errorMessage } from '../api.js';
import { cleaningSummary } from '../cleaning.js';
import { plural } from './AddDocumentForm.jsx';
import FormField from './FormField.jsx';

const displayDate = (value) => (value ? new Date(value).toLocaleString() : '');
const FILE_PATTERN = /\.(pdf|txt|md)$/i;

/** The settings of a document that can be edited, as the API wants them back. */
const editable = (doc) => ({ title: doc.title, source_url: doc.source_url, category: doc.category, description: doc.description });

function statusText(doc) {
  if (doc.status === 'failed') {
    return `Failed: ${doc.process_error}${doc.chunk_count ? ` Its earlier ${plural(doc.chunk_count, 'passage')} are still in use.` : ''}`;
  }
  if (doc.status === 'processed') return `Processed: ${plural(doc.chunk_count, 'passage')} · ${displayDate(doc.processed_at)}`;
  return 'Not processed yet';
}

/**
 * One document in the dataset, with everything a developer can do to it.
 *
 * @param {object} props
 * @param {object} props.document  a document as returned by GET /api/documents
 * @param {() => Promise<void>} props.onChanged  reload the list after any change
 */
export default function DocumentCard({ document: doc, onChanged }) {
  const [busy, setBusy] = useState(null); // 'toggle' | 'save' | 'replace' | 'reload' | 'remove'
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(editable(doc));
  const [replacement, setReplacement] = useState(null);
  const [replacementKey, setReplacementKey] = useState(0);
  const [message, setMessage] = useState(null); // { kind: 'right' | 'wrong', text }

  const base = `/api/documents/${doc.id}`;
  const isFile = doc.source_type === 'file';

  /** Run an action; show its outcome on the card and refresh the list. */
  async function run(what, action, successText) {
    setBusy(what);
    setMessage(null);
    try {
      const result = await action();
      setMessage({ kind: 'right', text: typeof successText === 'function' ? successText(result) : successText });
      await onChanged();
      return true;
    } catch (e) {
      setMessage({ kind: 'wrong', text: errorMessage(e) });
      if (e.status === 409) onChanged(); // someone else changed it: show the current version
      return false;
    } finally {
      setBusy(null);
    }
  }

  const toggle = () =>
    run(
      'toggle',
      () => api.patch(base, { ...editable(doc), enabled: !doc.enabled, revision: doc.revision }),
      doc.enabled ? 'Switched off: the chatbot will stop using this document.' : 'Switched on: the chatbot can use this document again.',
    );

  async function save(event) {
    event.preventDefault();
    const saved = await run('save', () => api.patch(base, { ...form, enabled: doc.enabled, revision: doc.revision }), 'Saved.');
    if (saved) setEditing(false);
  }

  function startEditing() {
    setForm(editable(doc));
    setMessage(null);
    setEditing(true);
  }

  function pickReplacement(event) {
    const selected = event.target.files?.[0];
    setMessage(null);
    if (selected && (!FILE_PATTERN.test(selected.name) || selected.size > MAX_FILE_BYTES)) {
      setMessage({ kind: 'wrong', text: `Choose a PDF, text (.txt) or Markdown (.md) file of ${MAX_FILE_MB} MB or smaller.` });
      setReplacementKey((key) => key + 1);
      return setReplacement(null);
    }
    setReplacement(selected ?? null);
  }

  async function replaceFile(event) {
    event.preventDefault();
    if (!replacement) return setMessage({ kind: 'wrong', text: 'Choose a file first.' });
    const data = new FormData();
    data.append('file', replacement);
    data.append('revision', String(doc.revision));
    const replaced = await run('replace', () => api.upload(`${base}/file`, data),
      ({ chunks, cleaning }) => `Replaced the file and rebuilt ${plural(chunks, 'passage')}. ${cleaningSummary(cleaning)}`);
    if (replaced) {
      setReplacement(null);
      setReplacementKey((key) => key + 1);
    }
  }

  const reload = () => run('reload', () => api.post(`${base}/reload`),
    ({ chunks, cleaning }) => `Reloaded (${plural(chunks, 'passage')}). ${cleaningSummary(cleaning)}`);

  function remove() {
    if (!window.confirm(`Remove "${doc.title}" from the dataset? The chatbot will stop using it, and its stored file and passages are deleted.`)) return;
    run('remove', () => api.delete(base), ({ chunks }) => `Removed ${doc.title} (${plural(chunks, 'passage')}).`);
  }

  const disabled = busy !== null;

  return (
    <li className="card">
      <div className="dataset-heading">
        <h3>{doc.source_type === 'url' && doc.source_url ? <a href={doc.source_url} target="_blank" rel="noopener noreferrer">{doc.title}</a> : doc.title}</h3>
        <label className="document-status choice" title="Whether the chatbot may use this document">
          <input type="checkbox" checked={doc.enabled} disabled={disabled} onChange={toggle} aria-label={`Let the chatbot use ${doc.title}`} />
          {doc.enabled ? 'Used by the chatbot' : 'Switched off'}
        </label>
      </div>
      <p className="document-meta">
        {isFile ? 'File' : 'Web page'} · {doc.category && <>{doc.category} · </>}Revision {doc.revision} · Updated {displayDate(doc.updated_at)}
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
            <FormField id={`title-${doc.id}`} type="text" label="Title" required maxLength={200} value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
            <FormField id={`url-${doc.id}`} type="url" label={isFile ? 'Original source address (optional)' : 'Web page address'} maxLength={2000}
              required={!isFile} value={form.source_url} help={isFile ? 'For attribution only: a link is shown, nothing is fetched.' : 'Reload fetches this address again.'}
              onChange={(e) => setForm((f) => ({ ...f, source_url: e.target.value }))} />
            <FormField id={`category-${doc.id}`} type="text" label="Category (optional)" maxLength={80} value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} />
            <div className="field">
              <label htmlFor={`notes-${doc.id}`}>Notes (optional)</label>
              <textarea id={`notes-${doc.id}`} maxLength={MAX_DOCUMENT_NOTES} rows={3} value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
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
            <input key={replacementKey} id={`replace-${doc.id}`} type="file" accept=".pdf,.txt,.md" disabled={disabled} onChange={pickReplacement} />
            <button type="submit" className="btn btn-secondary btn-small" disabled={disabled || !replacement}>
              {busy === 'replace' ? 'Replacing…' : 'Replace and reload'}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
