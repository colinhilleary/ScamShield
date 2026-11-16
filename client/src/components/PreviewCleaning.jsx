import { useState } from 'react';

import { MAX_FILE_BYTES, MAX_FILE_MB } from '../../../shared/datasetLimits.js';
import { api, errorMessage } from '../api.js';
import { CLEANING_RULES, cleaningSummary } from '../cleaning.js';

const FILE_PATTERN = /\.(pdf|txt|md)$/i;
const KIND_LABELS = { pdf: 'PDF', markdown: 'Markdown file', text: 'Text', web: 'Web page' };

/**
 * Developer story 7: see what cleaning and preprocessing do to a file, a web page or pasted text before
 * adding it. Nothing is saved, embedded or stored, so it works even without Supabase.
 */
export default function PreviewCleaning() {
  const [mode, setMode] = useState('file'); // 'file' | 'url' | 'text'
  const [file, setFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [markdown, setMarkdown] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  function pickFile(event) {
    const selected = event.target.files?.[0];
    setError('');
    if (selected && (!FILE_PATTERN.test(selected.name) || selected.size > MAX_FILE_BYTES)) {
      setError(`Choose a PDF, text (.txt) or Markdown (.md) file of ${MAX_FILE_MB} MB or smaller.`);
      setFileInputKey((key) => key + 1);
      return setFile(null);
    }
    setFile(selected ?? null);
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (mode === 'file' && !file) return setError('Choose a file first.');
    setPending(true);
    try {
      if (mode === 'file') {
        const data = new FormData();
        data.append('file', file);
        setResult(await api.upload('/api/documents/preview', data));
      } else if (mode === 'url') {
        setResult(await api.post('/api/documents/preview', { url }));
      } else {
        setResult(await api.post('/api/documents/preview', { text, format: markdown ? 'markdown' : 'text' }));
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card" id="preview-cleaning" aria-labelledby="preview-heading">
      <h2 id="preview-heading">Preview cleaning</h2>
      <p className="help-text">
        Before a document is added, its text is cleaned: repeated headers and page numbers, contents pages,
        menus and "related articles" lists are removed, and lines broken mid-sentence are put back together.
        See what that does to a file, a web page or some text. Nothing is saved.
      </p>

      <form onSubmit={submit} aria-busy={pending}>
        <fieldset className="dataset-fields" disabled={pending}>
          <legend className="sr-only">What to preview</legend>
          <div role="radiogroup" aria-label="What to preview" className="button-row">
            {[['file', 'A file'], ['url', 'A website link'], ['text', 'Pasted text']].map(([value, label]) => (
              <label className="choice" key={value}>
                <input type="radio" name="preview-mode" checked={mode === value} onChange={() => setMode(value)} /> {label}
              </label>
            ))}
          </div>

          {mode === 'file' && (
            <div className="field">
              <label htmlFor="preview-file">File (PDF, .txt or .md)</label>
              <input key={fileInputKey} id="preview-file" type="file" accept=".pdf,.txt,.md" onChange={pickFile} />
            </div>
          )}
          {mode === 'url' && (
            <div className="field">
              <label htmlFor="preview-url">Web page address</label>
              <input id="preview-url" type="url" placeholder="https://" required value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
          )}
          {mode === 'text' && (
            <>
              <div className="field">
                <label htmlFor="preview-text">Text</label>
                <textarea id="preview-text" rows={6} required value={text} onChange={(e) => setText(e.target.value)} />
              </div>
              <label className="choice">
                <input type="checkbox" checked={markdown} onChange={(e) => setMarkdown(e.target.checked)} /> Treat it as Markdown
              </label>
            </>
          )}

          <div aria-live="polite">{error && <p className="feedback feedback-wrong" role="alert">{error}</p>}</div>
          <div className="dataset-actions">
            <button type="submit" className="btn">{pending ? 'Cleaning… (large files can take a minute)' : 'Preview'}</button>
          </div>
        </fieldset>
      </form>

      {result && <PreviewResult result={result} />}
    </section>
  );
}

function PreviewResult({ result }) {
  const { report } = result;
  return (
    <div className="preview-result" aria-live="polite">
      <h3>{result.source}</h3>
      <p className="document-meta">
        {KIND_LABELS[result.kind] ?? result.kind} · {report.charsBefore.toLocaleString()} characters before,{' '}
        {report.charsAfter.toLocaleString()} after · {result.passageCount.toLocaleString()} passage{result.passageCount === 1 ? '' : 's'}
      </p>
      <p className="feedback feedback-right">{cleaningSummary(report)}</p>

      <div className="table-wrap">
        <table className="data-table">
          <caption className="sr-only">What cleaning did</caption>
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col" className="num">Count</th>
              <th scope="col">Examples</th>
            </tr>
          </thead>
          <tbody>
            {CLEANING_RULES.map((rule) => (
              <tr key={rule.key}>
                <td>{rule.label}</td>
                <td className="num">{report[rule.key].toLocaleString()}</td>
                <td className="help">{rule.example ? report.examples[rule.example].map((line) => `"${line}"`).join(', ') : ''}</td>
              </tr>
            ))}
            <tr>
              <td>Ending cut (web pages)</td>
              <td className="num">{report.trailingSection ? 1 : 0}</td>
              <td className="help">
                {report.trailingSection && `"${report.trailingSection.heading}" and the ${report.trailingSection.chars.toLocaleString()} characters after it`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {result.truncated && <p className="help-text">This is a long document, so only the start of each text and the first 100 passages are shown.</p>}
      <div className="preview-panes">
        <div>
          <h4>Before</h4>
          <pre className="preview-text" tabIndex={0} aria-label="Text before cleaning">{result.before}</pre>
        </div>
        <div>
          <h4>After</h4>
          <pre className="preview-text" tabIndex={0} aria-label="Text after cleaning">{result.after}</pre>
        </div>
      </div>

      <details>
        <summary>
          {result.passages.length === 1 ? 'The 1 passage' : `The ${result.passages.length.toLocaleString()} passages`} the chatbot would search
        </summary>
        <ol className="passage-list">
          {result.passages.map((passage, i) => (
            <li key={i}>
              <span className="document-meta">{passage.page ? `Page ${passage.page} · ` : ''}{passage.text.length} characters</span>
              <p>{passage.text}</p>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
