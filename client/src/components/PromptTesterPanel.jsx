import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';

export default function PromptTesterPanel() {
  const [templates, setTemplates] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [question, setQuestion] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/api/dev/prompts')
      .then((data) => !cancelled && setTemplates(data))
      .catch((e) => !cancelled && setLoadError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, []);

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
        <div className="field">
          <label htmlFor="prompt-question">Try a question</label>
          <input
            type="text"
            id="prompt-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="How do gift card scams work?…"
          />
        </div>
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
            {preview.useRetrieval ? 'searches the knowledge base' : 'skips the knowledge base'}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}