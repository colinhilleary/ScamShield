import { useState } from 'react';
import { Link } from 'react-router-dom';

import { api, errorMessage } from '../api.js';
import FormField from '../components/FormField.jsx';
import KnowledgeBasePanel from '../components/KnowledgeBasePanel.jsx';
import { useTitle } from '../useTitle.js';

/** Developer story 6: add sources to the knowledge base by file upload or web scraping. */
export default function IngestPage() {
  useTitle('Add Knowledge');
  const [added, setAdded] = useState(0); // bumped after each add, to refresh the list
  const onAdded = () => setAdded((n) => n + 1);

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
        onAdded={onAdded}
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
        onAdded={onAdded}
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

      <KnowledgeBasePanel refreshSignal={added} />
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

