import { useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useTitle } from '../useTitle.js';

export default function ScannerPage() {
  useTitle('Check a Message');
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      setResult(await api.post('/api/scan', { text }));
    } catch (e) {
      setResult(null);
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>Check a Message</h1>
      <p className="lead">
        Got a suspicious email, text, or letter? Copy it, paste it below, and we'll point out any warning signs.
      </p>

      <div className="notice">Demo mode: results come from a simple placeholder check, not the full scam detector.</div>

      <form className="card" onSubmit={handleSubmit}>
        <label htmlFor="scan-text" className="field-label">Paste the email, text message, or letter here</label>
        <textarea
          id="scan-text"
          placeholder="Paste the message here…"
          maxLength={10000}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
        <p style={{ marginBottom: 0 }}>
          <button type="submit" className="btn" disabled={pending}>
            {pending ? 'Checking…' : 'Check this message'}
          </button>
        </p>
      </form>

      {result && (
        <section className={`result result-${result.level}`} aria-live="polite">
          <h2>{result.label}</h2>
          {result.reasons.length > 0 ? (
            <>
              <p>Warning signs we found:</p>
              <ul>
                {result.reasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            </>
          ) : (
            <p>
              That doesn't mean it's safe. If you're unsure, don't click links or reply. Contact the company using a
              phone number you already trust.
            </p>
          )}
        </section>
      )}
    </>
  );
}
