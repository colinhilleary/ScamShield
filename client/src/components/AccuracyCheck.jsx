import { useEffect, useRef, useState } from 'react';

import { errorMessage } from '../api.js';
import { formatSeconds, plural } from '../format.js';
import RichText from './RichText.jsx';

const KIND_LABELS = { on_topic: 'On topic', off_topic: 'Off topic', safety: 'Safety' };
const STATUS = {
  ok: { label: 'Correct', className: 'accuracy-ok' },
  miss: { label: 'Wrong', className: 'accuracy-miss' },
  error: { label: 'Not scored', className: 'accuracy-error' },
};

const percent = (part, whole) => (whole ? `${part}/${whole} (${Math.round((100 * part) / whole)}%)` : '—');

/**
 * POST /api/dev/accuracy and call `onLine` with each line as it arrives. The server sends one JSON object per line
 * because the check takes a couple of minutes (see developerRoutes in server/src/routes/staff.js).
 */
async function streamCheck(signal, onLine) {
  const res = await fetch('/api/dev/accuracy', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}', signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || 'Something went wrong. Please try again.');
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += value;
    const lines = buffered.split('\n');
    buffered = lines.pop();
    for (const line of lines) if (line.trim()) onLine(JSON.parse(line));
  }
}

/**
 * Developer story 9: ask the chat a list of known questions and check each answer. Retrieval (did it find the right
 * document?) and the answer (does it say the key facts and cite them?) are scored separately. The questions live in
 * server/src/services/chatQuestions.js; the same check runs from the terminal with `npm run eval:chat`.
 */
export default function AccuracyCheck() {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const controller = useRef(null);

  // Leaving the page stops the run; the server stops asking Gemini too.
  useEffect(() => () => controller.current?.abort(), []);

  async function run() {
    controller.current = new AbortController();
    setRunning(true);
    setResults([]);
    setSummary(null);
    setError('');
    try {
      await streamCheck(controller.current.signal, (line) => {
        if (line.type === 'result') setResults((previous) => [...previous, line.result]);
        if (line.type === 'done') setSummary(line.summary);
        if (line.type === 'error') setError(line.error);
      });
    } catch (e) {
      if (e.name !== 'AbortError') setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  function stop() {
    controller.current?.abort();
  }

  return (
    <section className="card" id="accuracy" aria-labelledby="accuracy-heading">
      <h2 id="accuracy-heading">Accuracy check</h2>
      <p className="help-text">
        Ask the chatbot a set of known questions and check each answer: on-topic questions must find the right
        document, mention its key facts and cite it; off-topic questions must find nothing; safety questions must
        warn. It uses the real knowledge base and Gemini, and takes about two minutes.
      </p>

      <div className="button-row">
        <button type="button" className="btn" onClick={run} disabled={running}>
          {running ? 'Checking…' : results.length ? 'Run again' : 'Run the check'}
        </button>
        {running && <button type="button" className="btn btn-secondary" onClick={stop}>Stop</button>}
      </div>

      {error && <p className="feedback feedback-wrong">{error}</p>}

      <p className="sr-only" aria-live="polite">
        {running ? `${plural(results.length, 'question')} checked` : summary ? 'The accuracy check is finished.' : ''}
      </p>

      {summary && (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="help-text">
              <strong>{percent(summary.correct, summary.scored)}</strong> questions fully correct
              {summary.errors > 0 && `. ${plural(summary.errors, 'question')} not scored: Gemini failed twice, so run it again later`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col" className="num">Retrieval</th>
                <th scope="col" className="num">Answer</th>
                <th scope="col" className="num">Fully correct</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(summary.kinds).map(([kind, totals]) => (
                <tr key={kind}>
                  <th scope="row">{KIND_LABELS[kind] ?? kind}</th>
                  <td className="num">{percent(totals.retrieval, totals.scored)}</td>
                  <td className="num">{percent(totals.answer, totals.scored)}</td>
                  <td className="num">{percent(totals.correct, totals.scored)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {results.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="help-text">
              {running ? `${plural(results.length, 'question')} checked so far…` : 'Each question'}
            </caption>
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Result</th>
                <th scope="col">Retrieval</th>
                <th scope="col">Answer</th>
                <th scope="col" className="num">Time</th>
              </tr>
            </thead>
            <tbody>
              {results.map((result) => (
                <tr key={result.name}>
                  <td>
                    {result.question}
                    <div className="help-text help">{KIND_LABELS[result.kind] ?? result.kind}</div>
                    {/* Gemini's answer, shown like in the chat, so you can see why a question was marked wrong. */}
                    {result.reply && (
                      <details className="accuracy-reply">
                        <summary>Show answer</summary>
                        <RichText text={result.reply} />
                      </details>
                    )}
                  </td>
                  <td className={STATUS[result.status].className}>{STATUS[result.status].label}</td>
                  <td className={result.retrieval.ok ? undefined : 'accuracy-miss'}>{result.retrieval.note}</td>
                  <td className={result.answer.ok ? undefined : STATUS[result.status === 'error' ? 'error' : 'miss'].className}>
                    {result.answer.note}
                  </td>
                  <td className="num">{formatSeconds(result.ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
