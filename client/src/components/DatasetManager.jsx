import { useCallback, useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';
import AddDocumentForm from './AddDocumentForm.jsx';
import DocumentCard from './DocumentCard.jsx';

/**
 * The dataset on the Developer Tools page: add files and web pages, and manage each document (switch it
 * on or off for the chatbot, edit it, replace its file, reload it, remove it).
 */
export default function DatasetManager() {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setDocuments((await api.get('/api/documents')).documents);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section id="dataset" aria-labelledby="dataset-heading">
      <div className="dataset-heading">
        <div>
          <h2 id="dataset-heading">Dataset</h2>
          <p>
            Add files and web pages for the chatbot to learn from. Each one is read, split into passages and stored.
            Switch a document off to stop the chatbot using it without deleting it.
          </p>
        </div>
      </div>

      <AddDocumentForm onAdded={load} />

      <div className="dataset-heading">
        <h3>Documents{documents ? ` (${documents.length})` : ''}</h3>
        <button type="button" className="btn btn-secondary btn-small" onClick={load}>Refresh list</button>
      </div>
      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {!documents && !error && <p role="status">Loading documents…</p>}
      {documents?.length === 0 && <p>No documents have been added yet.</p>}
      <ul className="document-list">
        {documents?.map((document) => (
          <DocumentCard key={document.id} document={document} onChanged={load} />
        ))}
      </ul>
    </section>
  );
}
