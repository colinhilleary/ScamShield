import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { redactSensitive } from '../../../shared/redact.js';
import { api, errorMessage } from '../api.js';
import SourceList from '../components/SourceList.jsx';
import { useTitle } from '../useTitle.js';

// End User story 13. The server's answer is described in server/src/services/scanner.js.
const LEVEL_NAMES = { high: 'High risk', medium: 'Be careful', low: 'Low risk' };
const MAX_LENGTH = 10000;
const FTC = 'https://reportfraud.ftc.gov/';

const NEXT_STEPS = {
  high: [
    'Don’t reply, click any links or call any number in the message.',
    'Don’t pay, and don’t share codes, passwords or card numbers.',
    'If it names a company or agency, contact them yourself, using the number on your card, bill or their official website.',
    <>Report it at <a href={FTC} target="_blank" rel="noopener noreferrer">ReportFraud.ftc.gov</a>, then delete it.</>,
  ],
  medium: [
    'Don’t act on it yet. A real company will wait while you check.',
    'Contact the company or person yourself, using a number or website you already trust, not one from this message.',
    'Ask someone you trust to look at it with you.',
  ],
  low: [
    'If it asks for money or personal details, check with the sender first, using contact details you already have.',
    'Scammers change their wording all the time. If something feels off, trust that feeling.',
  ],
};

const ALREADY_ACTED = [
  'Paid by card or bank transfer? Call your bank now, using the number on the back of your card, and ask them to stop or reverse it.',
  'Paid with a gift card? Call the company that sold the card straight away, and keep the card and the receipt.',
  'Shared a password? Change it now, and on every other account where you use it.',
  <>Gave your Social Security number? Get a recovery plan at <a href="https://www.identitytheft.gov/" target="_blank" rel="noopener noreferrer">IdentityTheft.gov</a>.</>,
  'Let someone into your computer? Turn it off and have it checked before you bank online again.',
];

/** The message as it was checked, with each warning sign marked and numbered to match the list. */
function MarkedMessage({ text, highlights }) {
  const pieces = [];
  let at = 0;
  for (const { start, end, reason } of highlights) {
    if (start > at) pieces.push(text.slice(at, start));
    pieces.push(
      <mark key={start} className="flag">
        {text.slice(start, end)}
        <sup aria-hidden="true">{reason + 1}</sup>
        <span className="sr-only"> (warning sign {reason + 1})</span>
      </mark>,
    );
    at = end;
  }
  pieces.push(text.slice(at));
  return <blockquote className="checked-message">{pieces}</blockquote>;
}

function Result({ result, checked, onAsk, onReset }) {
  const headingRef = useRef(null);
  useEffect(() => headingRef.current?.focus(), [result]);
  const { level, label, summary, method, reasons, highlights, sources } = result;

  return (
    <section className={`result result-${level}`} aria-labelledby="result-heading">
      <span className="result-level">{LEVEL_NAMES[level]}</span>
      <h2 id="result-heading" ref={headingRef} tabIndex={-1}>{label}</h2>
      {summary && <p className="result-summary">{summary}</p>}
      {method === 'rules' && (
        <p className="help-text">Our AI checker couldn’t be reached, so this result comes from a simpler check for common warning signs.</p>
      )}

      {reasons.length > 0 ? (
        <>
          <h3>Warning signs we found</h3>
          <ol className="reason-list">
            {reasons.map((reason, index) => (
              <li key={index}>
                <span className="reason-number" aria-hidden="true">{index + 1}</span>
                <span>
                  {reason.text}
                  {reason.sources.map((n) => <span key={n} className="cite" title={`Source ${n}`}>{n}</span>)}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>That doesn’t mean it’s safe. If you’re unsure, don’t click links or reply.</p>
      )}

      {highlights.length > 0 && (
        <>
          <h3>Where they are in the message</h3>
          <MarkedMessage text={checked} highlights={highlights} />
        </>
      )}

      <h3>What to do now</h3>
      <ul className="next-steps">
        {NEXT_STEPS[level].map((step, index) => <li key={index}>{step}</li>)}
      </ul>
      <details className="already-acted">
        <summary>Already paid, clicked a link or shared something?</summary>
        <p>Act quickly. It’s not your fault, and the sooner you start, the more can be undone.</p>
        <ul>{ALREADY_ACTED.map((step, index) => <li key={index}>{step}</li>)}</ul>
        <p>Then report what happened at <a href={FTC} target="_blank" rel="noopener noreferrer">ReportFraud.ftc.gov</a>.</p>
      </details>

      <SourceList sources={sources} />

      <div className="result-actions">
        <button type="button" className="btn btn-secondary" onClick={onAsk}>Ask about this message</button>
        <button type="button" className="btn btn-secondary" onClick={onReset}>Check another message</button>
      </div>
    </section>
  );
}

export default function ScannerPage() {
  useTitle('Check a Message');
  const navigate = useNavigate();
  const textareaRef = useRef(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [checked, setChecked] = useState(''); // the text the result is about (the server trims it the same way)
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      const answer = await api.post('/api/scan', { text });
      setChecked(text.trim());
      setResult(answer);
    } catch (e) {
      setResult(null);
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  function reset() {
    setText('');
    setResult(null);
    textareaRef.current?.focus();
  }

  function askInChat() {
    // The chat sends what it's given to Gemini, so take out card numbers and codes here too.
    const quoted = redactSensitive(checked).replace(/\s+/g, ' ').slice(0, 1500);
    navigate('/chat', { state: { prefill: `I got this message. Is it a scam, and what should I do? "${quoted}"` } });
  }

  return (
    <>
      <div className="page-intro">
        <h1>Check a Message</h1>
        <p className="lead">
          Got a suspicious email, text or letter? Paste it below and we’ll point out the warning signs.
        </p>
      </div>

      <div className="scan-layout">
        <div>
          <form className="card" onSubmit={handleSubmit}>
            <label htmlFor="scan-text" className="field-label">The message you received</label>
            <textarea
              ref={textareaRef}
              id="scan-text"
              placeholder="Paste the whole message here, including who it’s from and any links."
              maxLength={MAX_LENGTH}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
            <div className="form-actions">
              <button type="submit" className="btn" disabled={pending}>
                {pending ? 'Checking…' : 'Check this message'}
              </button>
              <span className="help-text">
                Nothing you paste is saved. Card numbers, ID numbers and one-time codes are removed before our AI
                (Google Gemini) reads the message.
              </span>
            </div>
          </form>

          {result && <Result result={result} checked={checked} onAsk={askInChat} onReset={reset} />}
        </div>

        <aside className="scan-aside">
          <h2>Common warning signs</h2>
          <ul className="sign-list">
            <li><strong>Pay a strange way.</strong> Gift cards, wire transfers, crypto or a courier picking up cash.</li>
            <li><strong>Act right now.</strong> A deadline, a threat of arrest, or an account about to close.</li>
            <li><strong>Keep it secret.</strong> “Don’t tell your bank” or “don’t tell your family.”</li>
            <li><strong>A prize you never entered.</strong> But first you must pay a fee or tax.</li>
            <li><strong>Confirm your details.</strong> Passwords, codes or your Social Security number.</li>
            <li><strong>A link that’s slightly off.</strong> paypa1.com, amazon-support.help, or a shortened bit.ly link.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}
