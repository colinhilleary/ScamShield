import { useState } from 'react';

import { MAX_DOCUMENT_NOTES, MAX_FILE_BYTES, MAX_FILE_MB } from '../../../shared/datasetLimits.js';
import { api, errorMessage } from '../api.js';
import { cleaningSummary } from '../cleaning.js';
import FormField from './FormField.jsx';

const FILE_PATTERN = /\.(pdf|txt|md)$/i;
const EMPTY = { url: '', title: '', category: '', description: '', enabled: true };

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Add a document to the dataset: a file (PDF, text or Markdown) or a website link. The server reads it,
 * splits it into passages and stores them, so this can take a while for a large file.
 *
 * @param {object} props
 * @param {(result: { document: object, chunks: number, cleaning: object }) => void} props.onAdded
 */
export default function AddDocumentForm({ onAdded }) {
  const [kind, setKind] = useState('file'); // 'file' | 'url'
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  function clearFile() {
    setFile(null);
    setFileInputKey((key) => key + 1); // a new key empties the file input
  }

  function pickFile(event) {
    const selected = event.target.files?.[0];
    setError('');
    if (!selected) return setFile(null);
    if (!FILE_PATTERN.test(selected.name) || selected.size > MAX_FILE_BYTES) {
      setError(`Choose a PDF, text (.txt) or Markdown (.md) file of ${MAX_FILE_MB} MB or smaller.`);
      return clearFile();
    }
    setFile(selected);
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (kind === 'file' && !file) return setError('Choose a file first.');

    setPending(true);
    try {
      let response;
      if (kind === 'file') {
        const data = new FormData();
        data.append('file', file);
        for (const field of ['title', 'category', 'description']) if (form[field].trim()) data.append(field, form[field].trim());
        data.append('enabled', String(form.enabled));
        response = await api.upload('/api/documents/upload', data);
      } else {
        const { url, title, category, description, enabled } = form;
        response = await api.post('/api/documents/url', { url, title, category, description, enabled });
      }
      setResult(response);
      setForm(EMPTY);
      clearFile();
      onAdded(response);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} aria-busy={pending}>
      <h3>Add a document</h3>
      <fieldset className="dataset-fields" disabled={pending}>
        <legend className="sr-only">New document</legend>

        <div className="field">
          <span className="field-label" id="kind-label">What are you adding?</span>
          <div role="radiogroup" aria-labelledby="kind-label">
            <label className="choice">
              <input type="radio" name="kind" checked={kind === 'file'} onChange={() => setKind('file')} /> A file (PDF, text or Markdown)
            </label>
            <label className="choice">
              <input type="radio" name="kind" checked={kind === 'url'} onChange={() => setKind('url')} /> A website link
            </label>
          </div>
        </div>

        {kind === 'file' ? (
          <div className="field">
            <label htmlFor="add-file">File</label>
            <input key={fileInputKey} id="add-file" type="file" accept=".pdf,.txt,.md" onChange={pickFile} />
            <div className="help">Up to {MAX_FILE_MB} MB. PDFs are read page by page, so answers can cite page numbers. Scanned (image-only) PDFs have no text to read.</div>
          </div>
        ) : (
          <FormField
            id="add-url"
            type="url"
            label="Web page address"
            placeholder="https://"
            required
            help="The page's main text is kept; menus, ads and footers are dropped."
            {...bind('url')}
          />
        )}

        <FormField
          id="add-title"
          type="text"
          label="Title (optional)"
          maxLength={200}
          help={kind === 'file' ? 'Shown to users when the chatbot cites it. Defaults to the file name.' : "Shown to users when the chatbot cites it. Defaults to the page's own title."}
          {...bind('title')}
        />
        <FormField id="add-category" type="text" label="Category (optional)" maxLength={80} {...bind('category')} />
        <div className="field">
          <label htmlFor="add-notes">Notes (optional)</label>
          <textarea id="add-notes" maxLength={MAX_DOCUMENT_NOTES} rows={3} {...bind('description')} />
        </div>
        <label className="choice">
          <input type="checkbox" checked={form.enabled} onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} />
          Let the chatbot use this document
        </label>

        <div aria-live="polite">
          {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
          {result && (
            <p className="feedback feedback-right">
              Added <strong>{result.document.title}</strong> as {plural(result.chunks, 'passage')}. {cleaningSummary(result.cleaning)}
            </p>
          )}
        </div>
        <div className="dataset-actions">
          <button type="submit" className="btn">
            {pending ? 'Adding… (large files can take a minute)' : kind === 'file' ? 'Upload and add' : 'Read page and add'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
