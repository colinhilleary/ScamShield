import { useEffect, useRef, useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useTitle } from '../useTitle.js';

const SUGGESTIONS = [
  'How can I tell if a phone call is a scam?',
  'I gave someone my bank details. What now?',
  'Is a gift card payment ever safe?',
];

const GREETING = "Hello! I'm here to help you stay safe from scams. What would you like to know?";

// Why an answer is general guidance, by the server's retrievalStatus (see server/src/services/ragPipeline.js).
// 'connected' means the search ran but nothing matched well enough.
const GENERAL_ANSWER_REASONS = {
  not_configured: 'Dataset retrieval is not connected',
  unavailable: 'Dataset search is temporarily unavailable',
};

// The server keeps only this much of the conversation (MAX_HISTORY_* in server/src/routes/chat.js), so don't send
// more: a long chat would otherwise outgrow the request size limit.
const HISTORY_MESSAGES = 10;
const HISTORY_TEXT_LENGTH = 4000;

/** The earlier conversation the server gives Gemini: real questions and answers, not the greeting, errors or "Thinking…". */
function historyOf(messages) {
  return messages
    .filter((m) => m.id !== 0 && !m.pending && !m.failed)
    .slice(-HISTORY_MESSAGES)
    .map((m) => ({ role: m.who === 'user' ? 'user' : 'assistant', text: m.text.slice(0, HISTORY_TEXT_LENGTH) }));
}

/** Where a citation leads: the web page itself, or a download of the stored file. */
function SourceLink({ source }) {
  if (source.source_url) {
    return <a href={source.source_url} target="_blank" rel="noopener noreferrer">{source.title}</a>;
  }
  if (source.document_id) {
    return <a href={`/api/sources/${source.document_id}/file`} download>{source.title} (download)</a>;
  }
  return source.title;
}

export default function ChatPage() {
  useTitle('Ask a Question');
  const [messages, setMessages] = useState([{ id: 0, who: 'bot', text: GREETING }]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const nextId = useRef(1);
  const windowRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const el = windowRef.current;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function send(text) {
    const question = text.trim();
    if (!question || sending) return;

    const userId = nextId.current++;
    const replyId = nextId.current++;
    const history = historyOf(messages);
    setMessages((all) => [
      ...all,
      { id: userId, who: 'user', text: question },
      { id: replyId, who: 'bot', text: 'Thinking…', pending: true },
    ]);
    setSending(true);

    let reply;
    let sources = [];
    let answerType;
    let retrievalStatus;
    let failed = false;
    try {
      const data = await api.post('/api/chat/send', { message: question, history });
      reply = data.reply;
      sources = data.sources || [];
      answerType = data.answerType;
      retrievalStatus = data.retrievalStatus;
    } catch (error) {
      reply = errorMessage(error);
      failed = true;
    }
    setMessages((all) => all.map((m) => (m.id === replyId
      ? { ...m, text: reply, sources, answerType, retrievalStatus, pending: false, failed }
      : m)));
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
    <>
      <h1>Ask a Question</h1>
      <p className="lead">
        Ask anything about scams: how to spot one, or what to do if you think you've already been caught by one.
      </p>

      <div className="suggestions" aria-label="Example questions">
        {SUGGESTIONS.map((suggestion) => (
          <button key={suggestion} type="button" className="chip" disabled={sending} onClick={() => send(suggestion)}>
            {suggestion}
          </button>
        ))}
      </div>

      <div ref={windowRef} className="chat-window" role="log" aria-live="polite" aria-label="Conversation">
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.who}`}>
            {m.answerType === 'general' && <p className="answer-label">General guidance · {GENERAL_ANSWER_REASONS[m.retrievalStatus] ?? 'No matching dataset source'}</p>}
            {m.text}
            {m.sources?.length > 0 && (
              <div className="chat-sources">
                <strong>Retrieved sources</strong>
                <ul>{m.sources.map((source) => (
                  <li key={source.id}>[{source.number}] <SourceLink source={source} /></li>
                ))}</ul>
              </div>
            )}
          </div>
        ))}
      </div>

      <form className="chat-form" autoComplete="off" onSubmit={handleSubmit}>
        <label htmlFor="chat-input" className="sr-only">Your question</label>
        <input
          ref={inputRef}
          id="chat-input"
          type="text"
          placeholder="Type your question here…"
          maxLength={2000}
          required
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn" disabled={sending}>Send</button>
      </form>
    </>
  );
}
