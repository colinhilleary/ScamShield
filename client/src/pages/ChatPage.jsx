import { useEffect, useRef, useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useTitle } from '../useTitle.js';

const SUGGESTIONS = [
  'How can I tell if a phone call is a scam?',
  'I gave someone my bank details. What now?',
  'Is a gift card payment ever safe?',
];

const GREETING = "Hello! I'm here to help you stay safe from scams. What would you like to know?";

// The label above each answer, by the server's answerType (see server/src/routes/chat.js).
// Small talk ('conversation') gets no label.
const ANSWER_LABELS = {
  grounded: "From ScamShield's reference material. Check the sources below.",
  not_found: 'Not answered: nothing in the reference material covers this',
};

function sourcePages(pages) {
  if (!pages?.length) return '';
  return pages.length === 1 ? `, page ${pages[0]}` : `, pages ${pages.join(', ')}`;
}

// How many earlier exchanges (question + answer) are sent with each question, so follow-ups like
// "what should I do next?" make sense. Must not exceed MAX_HISTORY_TURNS on the server.
const HISTORY_EXCHANGES = 10;
const HISTORY_TEXT_LENGTH = 4000; // longer turns are cut, so the request stays under the server's size limit

/** Earlier exchanges that got a real answer, oldest first, as { role: 'user' | 'model', text } turns. */
function conversationHistory(messages) {
  const turns = [];
  for (let i = 1; i < messages.length; i++) {
    const question = messages[i - 1];
    const answer = messages[i];
    if (question.who === 'user' && answer.who === 'bot' && answer.ok) {
      turns.push(
        { role: 'user', text: question.text.slice(0, HISTORY_TEXT_LENGTH) },
        { role: 'model', text: answer.text.slice(0, HISTORY_TEXT_LENGTH) },
      );
    }
  }
  return turns.slice(-HISTORY_EXCHANGES * 2);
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

    const history = conversationHistory(messages);
    const userId = nextId.current++;
    const replyId = nextId.current++;
    setMessages((all) => [
      ...all,
      { id: userId, who: 'user', text: question },
      { id: replyId, who: 'bot', text: 'Thinking…' },
    ]);
    setSending(true);

    let reply;
    let sources = [];
    let answerType;
    let retrievalStatus;
    let ok = false;
    try {
      const data = await api.post('/api/chat/send', { message: question, history });
      ok = true;
      reply = data.reply;
      sources = data.sources || [];
      answerType = data.answerType;
      retrievalStatus = data.retrievalStatus;
    } catch (error) {
      reply = errorMessage(error);
    }
    setMessages((all) => all.map((m) => (m.id === replyId ? { ...m, text: reply, ok, sources, answerType, retrievalStatus } : m)));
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
            {ANSWER_LABELS[m.answerType] && (
              <p className={`answer-label answer-${m.answerType}`}>
                {m.answerType === 'not_found' && m.retrievalStatus !== 'connected'
                  ? 'Not answered: the reference material could not be searched'
                  : ANSWER_LABELS[m.answerType]}
              </p>
            )}
            {m.text}
            {m.sources?.length > 0 && (
              <div className="chat-sources">
                <strong>Sources used in this answer</strong>
                <ol>{m.sources.map((source) => (
                  <li key={source.id} value={source.number}>
                    {source.source_url
                      ? <a href={source.source_url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                      : source.title}{sourcePages(source.pages)}
                    {source.excerpt && <blockquote className="source-excerpt">{source.excerpt}</blockquote>}
                  </li>
                ))}</ol>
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
