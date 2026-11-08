import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';
import FormField from './FormField.jsx';
import { MAX_DOCUMENT_NOTES, MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

const EMPTY = { title: '', source_url: '', category: '', description: '', enabled: true };
const statusLabel = (document) => document.file_version ? 'Awaiting parsing' : 'Awaiting PDF upload';
const displayDate = (value) => new Date(value).toLocaleString();

/** Source management only. Uploaded files are not parsed or indexed by this feature. */
export default function DatasetManager() {
  const [documents, setDocuments] = useState(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [file, setFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get('/api/dev/documents')
      .then((data) => { if (!cancelled) setDocuments(data.documents); })
      .catch((e) => { if (!cancelled) setError(errorMessage(e)); });
    return () => { cancelled = true; };
  }, []);

  const bind = (name) => ({ value: form[name],
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value })) });

  function clearFile() {
    setFile(null);
    setFileInputKey((key) => key + 1);
  }

  function newDocument() {
    setForm({ ...EMPTY });
    clearFile();
    setError('');
    setNotice('');
  }

  async function refresh() {
    const data = await api.get('/api/dev/documents');
    setDocuments(data.documents);
  }

  async function reloadList() {
    setPending(true);
    setError('');
    try { await refresh(); } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  async function editDocument(id) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      const data = await api.get(`/api/dev/documents/${id}`);
      setForm(data.document);
      clearFile();
    } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  function selectFile(event) {
    const selected = event.target.files?.[0];
    setError('');
    if (!selected) { setFile(null); return; }
    if (selected.size > MAX_PDF_UPLOAD_BYTES || !/\.pdf$/i.test(selected.name)) {
      setError('Choose a PDF file of 10 MB or smaller.');
      clearFile();
      return;
    }
    setFile(selected);
    if (!form.title) setForm((current) => ({ ...current, title: selected.name.replace(/\.pdf$/i, '').slice(0, 200) }));
  }

  async function saveDocument(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    let saved;
    try {
      const metadata = { title: form.title, source_url: form.source_url, category: form.category,
        description: form.description, enabled: form.enabled };
      const data = form.id
        ? await api.patch(`/api/dev/documents/${form.id}`, { ...metadata, revision: form.revision })
        : await api.post('/api/dev/documents', metadata);
      saved = data.document;
      setForm(saved);
      if (file) {
        try {
          const upload = await api.post(`/api/dev/documents/${saved.id}/file?revision=${saved.revision}`, file);
          saved = upload.document;
          setForm(saved);
          clearFile();
        } catch (e) {
          setNotice('Document details were saved. The PDF upload was not confirmed. Reload the saved document before retrying.');
          setError(errorMessage(e));
          clearFile();
          await refresh().catch(() => {});
          return;
        }
      }
      setNotice(saved.file_version
        ? 'Document saved in Supabase. The original PDF is stored; parsing is not connected yet.'
        : 'Document details saved in Supabase. You can upload its PDF later.');
      try { await refresh(); } catch { setError('Saved successfully, but the list could not refresh. Refresh the list to reload it.'); }
    } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  return (
    <section aria-labelledby="dataset-heading">
      <div className="dataset-heading">
        <div>
          <h2 id="dataset-heading">Dataset documents</h2>
          <p>Manage source documents and original PDFs in Supabase.</p>
        </div>
        <button type="button" className="btn btn-secondary" disabled={pending} onClick={newDocument}>New document</button>
      </div>
      <p className="notice">Uploads are stored for later processing. Parsing and chatbot indexing are not connected yet.</p>
      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {notice && <p className="feedback feedback-right" role="status">{notice}</p>}

      <form className="card" onSubmit={saveDocument} aria-busy={pending}>
        <h3>{form.id ? `Edit document · revision ${form.revision}` : 'Add a document'}</h3>
        <fieldset className="dataset-fields" disabled={pending}>
          <legend className="sr-only">Document details</legend>
          <FormField id="dataset-title" type="text" label="Title" required maxLength={200} {...bind('title')} />
          <FormField id="dataset-source" type="url" label="Original source URL (optional)" maxLength={2000}
            help="For attribution only. A URL does not import or scrape content." {...bind('source_url')} />
          <FormField id="dataset-category" type="text" label="Category (optional)" maxLength={80} {...bind('category')} />
          <div className="field">
            <label htmlFor="dataset-notes">Description or notes (optional)</label>
            <textarea id="dataset-notes" maxLength={MAX_DOCUMENT_NOTES} rows={3} {...bind('description')} />
          </div>
          <div className="field">
            <label htmlFor="dataset-pdf">{form.storage_path ? 'Replace PDF (optional)' : 'Upload original PDF (optional)'}</label>
            <input key={fileInputKey} id="dataset-pdf" type="file" accept=".pdf,application/pdf" onChange={selectFile} />
            <div className="help">Up to 10 MB. The file is stored without extracting its text.</div>
            {form.storage_path && <p>Current PDF: <a href={`/api/dev/documents/${form.id}/file`}>{form.original_filename}</a> · File version {form.file_version}</p>}
          </div>
          <label className="choice">
            <input type="checkbox" checked={form.enabled} onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} />
            Include in dataset
          </label>
          <div className="dataset-actions">
            <button type="submit" className="btn">{pending ? 'Please wait…' : 'Save document'}</button>
            {form.id && <button type="button" className="btn btn-secondary" onClick={() => editDocument(form.id)}>Reload saved version</button>}
            <button type="button" className="btn btn-secondary" onClick={newDocument}>Clear form</button>
          </div>
        </fieldset>
      </form>

      <div className="dataset-heading">
        <h3>Saved documents{documents ? ` (${documents.length})` : ''}</h3>
        <button type="button" className="btn btn-secondary" disabled={pending} onClick={reloadList}>Refresh list</button>
      </div>
      {!documents && !error && <p role="status">Loading documents…</p>}
      {documents?.length === 0 && <p>No documents have been added yet.</p>}
      <ul className="document-list">
        {documents?.map((item) => (
          <li key={item.id} className="card">
            <div className="dataset-heading">
              <h3>{item.title}</h3>
              <span className={`document-status ${item.enabled ? 'document-enabled' : ''}`}>{item.enabled ? 'Included in dataset' : 'Excluded from dataset'}</span>
            </div>
            <p className="document-meta">{item.category && <>{item.category} · </>}Revision {item.revision} · Updated {displayDate(item.updated_at)}</p>
            {item.description && <p>{item.description}</p>}
            <p>{statusLabel(item)}</p>
            {item.storage_path && <p><a href={`/api/dev/documents/${item.id}/file`}>Download {item.original_filename}</a> · File version {item.file_version}</p>}
            {item.source_url && <p><a href={item.source_url} target="_blank" rel="noopener noreferrer">Original source</a></p>}
            <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => editDocument(item.id)} aria-label={`Edit ${item.title}`}>Edit document</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
