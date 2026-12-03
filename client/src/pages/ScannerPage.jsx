import { useState } from 'react';
import { Link } from 'react-router-dom';

import { api, errorMessage } from '../api.js';
import { useTitle } from '../useTitle.js';

const LEVEL_NAMES = { high: 'High risk', medium: 'Be careful', low: 'Low risk' };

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
      <div className="page-intro">
        <h1>Check a Message</h1>
        <p className="lead">
          Got a suspicious email, text or letter? Paste it below and we'll point out the warning signs.
        </p>
      </div>

      <div className="scan-layout">
        <div>
          <p className="notice"><strong>Demo</strong> Results come from a simple keyword check, not the full scam detector yet.</p>

          <form className="card" onSubmit={handleSubmit}>
            <label htmlFor="scan-text" className="field-label">The message you received</label>
            <textarea
              id="scan-text"
              placeholder="Paste the whole message here, including who it's from if you can."
              maxLength={10000}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
            <div className="form-actions">
              <button type="submit" className="btn" disabled={pending}>
                {pending ? 'Checking…' : 'Check this message'}
              </button>
              <span className="help-text">Nothing you paste is saved.</span>
            </div>
          </form>

          {result && (
            <section className={`result result-${result.level}`} aria-live="polite">
              <span className="result-level">{LEVEL_NAMES[result.level]}</span>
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
              <p className="result-next">Still not sure? Ask about it on the <Link to="/chat">Ask a Question</Link> page.</p>
            </section>
          )}
        </div>

        <aside className="scan-aside">
          <h2>Common warning signs</h2>
          <ul className="sign-list">
            <li><strong>Pay a strange way.</strong> Gift cards, wire transfers, crypto or a courier picking up cash.</li>
            <li><strong>Act right now.</strong> A deadline, a threat of arrest, or an account about to close.</li>
            <li><strong>Keep it secret.</strong> "Don't tell your bank" or "don't tell your family."</li>
            <li><strong>A prize you never entered.</strong> But first you must pay a fee or tax.</li>
            <li><strong>Confirm your details.</strong> Passwords, codes or your Social Security number.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}
