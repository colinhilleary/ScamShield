import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { MAX_CHAT_MESSAGE, MAX_HISTORY_MESSAGES, MAX_HISTORY_TEXT_LENGTH } from '../../../shared/datasetLimits.js';
import { api, errorMessage } from '../api.js';
import RichText from '../components/RichText.jsx';
import SourceList from '../components/SourceList.jsx';
import { useTitle } from '../useTitle.js';

const SUGGESTIONS = [
  'How can I tell if a phone call is a scam?',
  'I gave someone my bank details. What now?',
  'Is a gift card payment ever safe?',
  'My "grandson" called asking for bail money.',
];

const GREETING = "Hello! I'm here to help you stay safe from scams. Ask me about a call, email or text that worried you, or what to do if you've already paid someone.";

// Why an answer is general guidance, by the server's retrievalStatus (see server/src/services/ragPipeline.js).
// 'connected' means the search ran but nothing matched well enough.
const GENERAL_ANSWER_REASONS = {
  connected: 'no matching reference found',
  not_configured: 'our reference library is not connected',
  unavailable: 'our reference library is busy right now',
  skipped: 'this kind of request does not use our reference library',
};

// The server keeps only this much of the conversation, so don't send
// more: a long chat would otherwise outgrow the request size limit.

/** The earlier conversation the server gives Gemini: real questions and answers, not the greeting, errors or "Thinking…". */
function historyOf(messages) {
  return messages
    .filter((m) => m.id !== 0 && !m.pending && !m.failed)
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.who === 'user' ? 'user' : 'assistant', text: m.text.slice(0, MAX_HISTORY_TEXT_LENGTH) }));
}

function Message({ message }) {
  if (message.who === 'user') {
    return (
      <div className="msg msg-user">
        <span className="sr-only">You asked: </span>{message.text}
      </div>
    );
  }
  return (
    <div className={`msg msg-bot${message.failed ? ' msg-failed' : ''}`}>
      <span className="msg-who">ScamShield</span>
      {message.pending ? (
        <p className="typing" role="status">Writing an answer…</p>
      ) : (
        <>
          {message.intent && message.intent !== 'general' && <p className="answer-label">{message.intentLabel}</p>}
          {message.answerType === 'general' && (
            <p className="answer-label">General guidance: {GENERAL_ANSWER_REASONS[message.retrievalStatus] ?? 'no matching reference found'}</p>
          )}
          <RichText text={message.text} />
          <SourceList sources={message.sources} />
        </>
      )}
    </div>
  );
}

export default function ChatPage() {
  useTitle('Ask a Question');
  const [messages, setMessages] = useState([{ id: 0, who: 'bot', text: GREETING }]);
  // "Ask about this message" on the Check a Message page arrives with the question filled in, ready to send.
  const { state } = useLocation();
  const [input, setInput] = useState(state?.prefill ?? '');
  const [sending, setSending] = useState(false);
  const nextId = useRef(1);
  const windowRef = useRef(null);
  const inputRef = useRef(null);

  // Scroll so the latest question sits at the top, with its answer below it. Jumping to the very bottom would
  // leave the reader at the end of a long answer, scrolling back up to find where it starts.
  useEffect(() => {
    const el = windowRef.current;
    const questions = el.querySelectorAll('.msg-user');
    const latest = questions[questions.length - 1];
    el.scrollTop = latest ? latest.offsetTop - 16 : el.scrollHeight; // .chat-window is position: relative
  }, [messages]);

  useEffect(() => {
    if (state?.prefill) inputRef.current?.focus();
  }, [state]);

  async function send(text) {
    const question = text.trim();
    if (!question || sending) return;

    const userId = nextId.current++;
    const replyId = nextId.current++;
    const history = historyOf(messages);
    setMessages((all) => [
      ...all,
      { id: userId, who: 'user', text: question },
      { id: replyId, who: 'bot', text: '', pending: true },
    ]);
    setSending(true);

    let answer;
    try {
      const { reply, sources = [], answerType, retrievalStatus, intent, intentLabel } = await api.post('/api/chat/send', { message: question, history });
      answer = { text: reply, sources, answerType, retrievalStatus, intent, intentLabel };
    } catch (error) {
      answer = { text: errorMessage(error), failed: true };
    }
    setMessages((all) => all.map((m) => (m.id === replyId ? { ...m, ...answer, pending: false } : m)));
    setSending(false);
    inputRef.current?.focus();
  }

  function handleSubmit(event) {
    event.preventDefault();
    const text = input;
    setInput('');
    send(text);
  }

  return (
    <div className="chat-layout">
      <div className="chat-intro">
        <h1>Ask a Question</h1>
        <p className="lead">
          How to spot a scam, or what to do if you think you've already been caught by one. Ask in your own words.
        </p>
      </div>

      <section className="chat-panel" aria-label="Conversation with ScamShield">
        <div ref={windowRef} className="chat-window" role="log" aria-live="polite">
          {messages.map((m) => <Message key={m.id} message={m} />)}
        </div>

        <form className="chat-form" autoComplete="off" onSubmit={handleSubmit}>
          <label htmlFor="chat-input" className="sr-only">Your question</label>
          <input
            ref={inputRef}
            id="chat-input"
            type="text"
            placeholder="Type your question here…"
            maxLength={MAX_CHAT_MESSAGE}
            required
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="btn" disabled={sending}>{sending ? 'Sending…' : 'Send'}</button>
        </form>
      </section>

      <aside className="chat-extras" aria-label="Example questions and safety tip">
        <p className="suggestions-label" id="suggestions-label">Or start with one of these</p>
        <ul className="suggestions" aria-labelledby="suggestions-label">
          {SUGGESTIONS.map((suggestion) => (
            <li key={suggestion}>
              <button type="button" className="suggestion" disabled={sending} onClick={() => send(suggestion)}>
                {suggestion}
              </button>
            </li>
          ))}
        </ul>

        <div className="safety-note">
          <p>
            <strong>We will never ask for your passwords.</strong>
            Don't type bank numbers, PINs or one-time codes here. You don't need them to get help, and if you do, we
            take them out before your question reaches our AI.
          </p>
        </div>
      </aside>
    </div>
  );
}
