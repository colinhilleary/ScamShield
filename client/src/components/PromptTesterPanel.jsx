import { useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useApiGet } from '../hooks.js';
import FormField from './FormField.jsx';

export default function PromptTesterPanel() {
  const { data: templates, error: loadError } = useApiGet('/api/dev/prompts');
  const [question, setQuestion] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handlePreview(event) {
    event.preventDefault();
    setBusy(true);
    setPreviewError('');
    try {
      setPreview(await api.post('/api/dev/prompts/preview', { message: question }));
    } catch (e) {
      setPreview(null);
      setPreviewError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" id="prompts">
      <h2>Prompts by question type</h2>
      <p className="help-text">
        Each question is sorted into a type, and the type decides the extra instructions and settings sent to the AI.
        Edit the types in <code>server/src/prompts/intents.js</code>.
      </p>

      <form onSubmit={handlePreview}>
        <FormField
          id="prompt-question"
          label="Try a question"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="How do gift card scams work?…"
        />
        <button type="submit" className="btn" disabled={busy || !question.trim()}>
          {busy ? 'Previewing…' : 'Preview prompt'}
        </button>
      </form>

      {previewError && <p className="feedback feedback-wrong">{previewError}</p>}
      {preview && (
        <div className="prompt-preview">
          <p>
            Type: <strong>{preview.label}</strong> <span className="help-text">({preview.reason})</span>
            <br />
            Temperature {preview.generationConfig.temperature} · up to {preview.generationConfig.maxOutputTokens} tokens ·{' '}
            {preview.useRetrieval ? 'searches the knowledge base' : 'skips the knowledge base'} ·{' '}
            {preview.grounded ? 'answers only from the knowledge base' : 'not grounded'}
          </p>
          <details>
            <summary>Full system instruction</summary>
            <pre className="preview-text">{preview.systemInstruction}</pre>
          </details>
        </div>
      )}

      {loadError && <p className="feedback feedback-wrong">{loadError}</p>}
      {templates && (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="help-text">All question types</caption>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">When it is used</th>
                <th scope="col" className="num">Temperature</th>
                <th scope="col" className="num">Max tokens</th>
                <th scope="col">Knowledge base</th>
                <th scope="col">Grounded</th>
              </tr>
            </thead>
            <tbody>
              {templates.intents.map((intent) => (
                <tr key={intent.id}>
                  <td>
                    <strong>{intent.label}</strong>
                    {intent.instructions && (
                      <details>
                        <summary className="help">Instructions</summary>
                        <pre className="preview-text">{intent.instructions}</pre>
                      </details>
                    )}
                  </td>
                  <td>{intent.description}</td>
                  <td className="num">{intent.temperature}</td>
                  <td className="num">{intent.maxOutputTokens}</td>
                  <td>{intent.useRetrieval ? 'Searched' : 'Skipped'}</td>
                  <td>{intent.grounded ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}