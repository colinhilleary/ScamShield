import { useApiGet } from '../hooks.js';
import AddDocumentForm from './AddDocumentForm.jsx';
import DocumentCard from './DocumentCard.jsx';

/**
 * The dataset on the Developer Tools page: add files and web pages, and manage each document (switch it
 * on or off for the chatbot, edit it, replace its file, reload it, remove it).
 */
export default function DatasetManager() {
  const { data, error, reload, setData } = useApiGet('/api/documents');
  const documents = data?.documents;

  // A card's change updates just that card, instead of fetching the whole list again.
  const changeDocuments = (change) => setData((current) => ({ ...current, documents: change(current.documents) }));
  const showUpdated = (updated) => changeDocuments((list) => list.map((doc) => (doc.id === updated.id ? updated : doc)));
  const dropRemoved = (id) => changeDocuments((list) => list.filter((doc) => doc.id !== id));
  // Adding a source that is already in the dataset updates that document, so take out any older copy first.
  const showAdded = ({ document: added }) => changeDocuments((list) => [added, ...list.filter((doc) => doc.id !== added.id)]);

  return (
    <section id="dataset" aria-labelledby="dataset-heading">
      <h2 id="dataset-heading">Dataset</h2>
      <p className="help-text">
        Add files and web pages for the chatbot to learn from. Each one is read, split into passages and stored.
        Switch a document off to stop the chatbot using it without deleting it.
      </p>

      <AddDocumentForm onAdded={showAdded} />

      <div className="dataset-heading">
        <h3>Documents{documents ? ` (${documents.length})` : ''}</h3>
        <button type="button" className="btn btn-secondary btn-small" onClick={reload}>Refresh list</button>
      </div>
      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {!documents && !error && <p role="status">Loading documents…</p>}
      {documents?.length === 0 && <p>No documents have been added yet.</p>}
      <ul className="document-list">
        {documents?.map((document) => (
          <DocumentCard key={document.id} document={document} onUpdated={showUpdated} onRemoved={dropRemoved} onConflict={reload} />
        ))}
      </ul>
    </section>
  );
}
