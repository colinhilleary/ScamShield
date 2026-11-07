import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';
import FormField from './FormField.jsx';
import { MAX_DOCUMENT_CHARACTERS, MAX_PDF_PAGES, MAX_PDF_UPLOAD_BYTES } from '../../../shared/datasetLimits.js';

const EMPTY_DOCUMENT = { title: '', source_url: '', content: '', category: '', enabled: true };

function displayDate(value) {
  return new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`).toLocaleString();
}

export default function DatasetManager() {
  const [documents, setDocuments] = useState(null);
  const [form, setForm] = useState({ ...EMPTY_DOCUMENT });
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

  useEffect(() => {
    if (form.id) document.getElementById('dataset-title')?.focus();
  }, [form.id]);

  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  async function refreshDocuments() {
    const data = await api.get('/api/dev/documents');
    setDocuments(data.documents);
  }

  async function reloadList() {
    setPending(true);
    setError('');
    try { await refreshDocuments(); } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  async function editDocument(id) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      const data = await api.get(`/api/dev/documents/${id}`);
      setForm(data.document);
    } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  function newDocument() {
    setForm({ ...EMPTY_DOCUMENT });
    setError('');
    setNotice('');
  }

  async function saveDocument(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        title: form.title, source_url: form.source_url, content: form.content,
        category: form.category, enabled: form.enabled,
      };
      const data = form.id
        ? await api.patch(`/api/dev/documents/${form.id}`, { ...payload, revision: form.revision })
        : await api.post('/api/dev/documents', payload);
      setForm(data.document);
      setNotice(data.document.enabled
        ? 'Document saved. The chatbot can use this version immediately.'
        : 'Document saved and disabled. The chatbot will not use it.');
      await refreshDocuments();
    } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  async function importPdf(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    if (file.size > MAX_PDF_UPLOAD_BYTES) {
      setError('PDF files must be 10 MB or smaller.');
      return;
    }
    if (form.content && !window.confirm('Replace the text in this form with text from this PDF?')) return;
    setPending(true);
    try {
      const data = await api.post('/api/dev/documents/extract-pdf', file);
      setForm((current) => ({ ...current, content: data.content,
        title: current.title || file.name.replace(/\.pdf$/i, '').slice(0, 200) }));
      setNotice(`Imported ${data.pages} pages. Review the text, then save the document.`);
    } catch (e) { setError(errorMessage(e)); }
    finally { setPending(false); }
  }

  return (
    <section id="dataset" aria-labelledby="dataset-heading">
      <div className="dataset-heading">
        <div>
          <h2 id="dataset-heading">Knowledge base</h2>
          <p>Add trusted source material and keep the chatbot's information up to date.</p>
        </div>
        <button className="btn btn-secondary" type="button" disabled={pending} onClick={newDocument}>
          New document
        </button>
      </div>

      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {notice && <p className="feedback feedback-right" role="status">{notice}</p>}

      <form className="card" onSubmit={saveDocument} aria-busy={pending}>
        <h3>{form.id ? `Edit document · revision ${form.revision}` : 'Add a document'}</h3>
        <fieldset className="dataset-fields" disabled={pending}>
          <legend className="sr-only">Document details</legend>
          <div className="field">
            <label htmlFor="dataset-pdf">Import text from a PDF (optional)</label>
            <input id="dataset-pdf" type="file" accept=".pdf,application/pdf" onChange={importPdf} />
            <div className="help">Up to 10 MB and {MAX_PDF_PAGES} pages. Scanned images need OCR first.</div>
          </div>
          <FormField id="dataset-title" label="Title" required maxLength={200} {...bind('title')} />
          <FormField id="dataset-source" label="Source URL (optional)" type="url" maxLength={2000}
            help="Link to the original source so readers can check it." {...bind('source_url')} />
          <FormField id="dataset-category" label="Category (optional)" maxLength={80}
            help="For example: phone scams, phishing, or recovery." {...bind('category')} />
          <div className="field">
            <label htmlFor="dataset-content">Source text</label>
            <textarea id="dataset-content" required maxLength={MAX_DOCUMENT_CHARACTERS} rows={10}
              aria-describedby="dataset-content-help" {...bind('content')} />
            <div id="dataset-content-help" className="help">
              {form.content.length.toLocaleString()} / {MAX_DOCUMENT_CHARACTERS.toLocaleString()} characters.
              {' '}Review the text before saving. Adding a URL does not import its contents.
            </div>
          </div>
          <label className="choice">
            <input type="checkbox" checked={form.enabled}
              onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} />
            Available to the chatbot
          </label>
          <p className="help">Changes take effect when you save. Disable outdated documents to exclude them from new answers.</p>
          <div className="dataset-actions">
            <button className="btn" type="submit">{pending ? 'Please wait…' : 'Save document'}</button>
            {form.id && <button className="btn btn-secondary" type="button" onClick={() => editDocument(form.id)}>
              Reload saved version
            </button>}
            <button className="btn btn-secondary" type="button" onClick={newDocument}>Clear form</button>
          </div>
        </fieldset>
      </form>

      <div className="dataset-heading">
        <h3>Saved documents{documents ? ` (${documents.length})` : ''}</h3>
        <button className="btn btn-secondary" type="button" disabled={pending} onClick={reloadList}>Refresh list</button>
      </div>
      {!documents && !error && <p role="status">Loading documents…</p>}
      {documents?.length === 0 && <p className="notice">No documents yet. Add your first trusted source above to give the chatbot information to search.</p>}
      <ul className="document-list">
        {documents?.map((item) => (
          <li className="card" key={item.id}>
            <div className="dataset-heading">
              <h3>{item.title}</h3>
              <span className={`document-status ${item.enabled ? 'document-enabled' : ''}`}>
                {item.enabled ? 'Ready for chat' : 'Disabled'}
              </span>
            </div>
            <p className="document-meta">
              {item.category && <>{item.category} · </>}
              Revision {item.revision} · Updated {displayDate(item.updated_at)}
            </p>
            {item.source_url && <p><a href={item.source_url} target="_blank" rel="noopener noreferrer">View original source</a></p>}
            <button className="btn btn-secondary" type="button" disabled={pending}
              onClick={() => editDocument(item.id)} aria-label={`Edit ${item.title}`}>Edit document</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
