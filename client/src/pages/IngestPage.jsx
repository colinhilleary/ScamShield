import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { api, errorMessage } from '../api.js';
import FormField from '../components/FormField.jsx';
import { useTitle } from '../useTitle.js';

const SOURCE_TYPES = { file_upload: 'File upload', web_scrape: 'Web page' };

/** Developer story 6: add sources to the knowledge base by file upload or web scraping. */
export default function IngestPage() {
  useTitle('Add Knowledge');
  const [sources, setSources] = useState(null);
  const [sourcesError, setSourcesError] = useState('');

  const loadSources = useCallback(async () => {
    setSourcesError('');
    try {
      setSources((await api.get('/api/ingest/sources')).sources);
    } catch (e) {
      setSourcesError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  return (
    <>
      <p><Link to="/dev">← Developer Tools</Link></p>
      <h1>Add Knowledge</h1>
      <p className="lead">
        Add trusted sources to the chatbot's knowledge base. Text is cleaned, split into passages and stored for
        the chatbot to search. Adding a source again replaces its old passages.
      </p>

      <IngestForm
        title="Upload a document"
        description="PDF, plain text (.txt) or Markdown (.md), up to 25 MB. PDFs are read page by page, so answers can cite page numbers. Scanned (image-only) PDFs have no text to read."
        submitLabel="Upload and add"
        onAdded={loadSources}
        send={(form) => api.upload('/api/ingest/upload', new FormData(form))}
      >
        <FormField id="upload-file" name="file" label="File" type="file" accept=".pdf,.txt,.md" required />
        <FormField
          id="upload-title"
          name="title"
          label="Title (optional)"
          type="text"
          maxLength={200}
          help="Shown to users when the chatbot cites this source. Defaults to the file name."
        />
      </IngestForm>

      <IngestForm
        title="Add a web page"
        description="Paste the address of an article (for example from the FTC, NCOA or AARP). The page's main text is kept and menus, ads and footers are dropped."
        submitLabel="Read page and add"
        onAdded={loadSources}
        send={(form) => {
          const data = new FormData(form);
          return api.post('/api/ingest/url', { url: data.get('url'), title: data.get('title') });
        }}
      >
        <FormField id="page-url" name="url" label="Page address (URL)" type="url" placeholder="https://" required />
        <FormField
          id="page-title"
          name="title"
          label="Title (optional)"
          type="text"
          maxLength={200}
          help="Defaults to the page's own title."
        />
      </IngestForm>

      <section className="card" aria-labelledby="sources-heading">
        <div className="card-heading">
          <h2 id="sources-heading">In the knowledge base</h2>
          <button type="button" className="btn btn-secondary btn-small" onClick={loadSources}>Refresh</button>
        </div>
        {sourcesError && <p className="feedback feedback-wrong" role="alert">{sourcesError}</p>}
        {!sources && !sourcesError && <p>Loading…</p>}
        {sources?.length === 0 && <p>Nothing has been added yet.</p>}
        {sources?.length > 0 && <SourcesTable sources={sources} />}
      </section>
    </>
  );
}

/** One ingestion method: a card with a form, a pending state and the result. */
function IngestForm({ title, description, submitLabel, send, onAdded, children }) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError('');
    setResult(null);
    setPending(true);
    try {
      setResult(await send(form));
      form.reset();
      onAdded();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>{title}</h2>
      <p className="lead">{description}</p>
      {children}
      <div aria-live="polite">
        {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
        {result && (
          <p className="feedback feedback-right">
            Added <strong>{result.source}</strong> as {result.chunks} {result.chunks === 1 ? 'passage' : 'passages'}.
          </p>
        )}
      </div>
      <p style={{ marginBottom: 0 }}>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? 'Adding… (large files can take a minute)' : submitLabel}
        </button>
      </p>
    </form>
  );
}

function SourcesTable({ sources }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Type</th>
            <th scope="col" className="num">Passages</th>
            <th scope="col">Added</th>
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
