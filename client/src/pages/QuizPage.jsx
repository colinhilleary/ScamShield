import { useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useApiGet } from '../hooks.js';
import { useTitle } from '../useTitle.js';

export default function QuizPage() {
  const { data, error: loadError } = useApiGet('/api/quiz/questions');
  const questions = data?.questions;
  const [answers, setAnswers] = useState({});
  const [results, setResults] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [pending, setPending] = useState(false);
  const error = submitError || loadError;

  useTitle(results ? 'Quiz Results' : 'Scam Quiz');

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setPending(true);
    try {
      setResults(await api.post('/api/quiz/submit', { answers }));
      window.scrollTo(0, 0);
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  function tryAgain() {
    setAnswers({});
    setResults(null);
    window.scrollTo(0, 0);
  }

  if (results) {
    const ratio = results.total ? results.score / results.total : 0;
    const message = ratio === 1
      ? "Perfect. You'd be very hard to fool."
      : ratio >= 0.7
        ? 'Well spotted. Read the ones you missed below. Scammers count on those small details.'
        : 'Scams are designed to look real, so this is normal. The explanations below show what to look for.';
    return (
      <>
        <h1>Your Results</h1>
        <div className="score-block">
          <p className="score">{results.score}<small> / {results.total}</small></p>
          <p className="score-message">{message}</p>
        </div>

        <ol className="quiz-list">
          {results.results.map((r, index) => (
            <li className="question" key={r.id}>
              <fieldset>
                <legend>Question {index + 1}</legend>
                <div className="scenario">{r.scenario}</div>
                <div className={`feedback ${r.correct ? 'feedback-right' : 'feedback-wrong'}`}>
                  <strong>{r.correct ? 'Correct.' : r.answered ? 'Not quite.' : 'You skipped this one.'}</strong>{' '}
                  This was {r.isScam ? 'a scam' : 'legitimate'}.
                </div>
                <p className="explanation">{r.explanation}</p>
              </fieldset>
            </li>
          ))}
        </ol>

        <button type="button" className="btn" onClick={tryAgain}>Take the quiz again</button>
      </>
    );
  }

  return (
    <>
      <div className="page-intro">
        <h1>Scam Quiz</h1>
        <p className="lead">
          Read each message or situation, then decide: is it a <strong>scam</strong> or is it <strong>legitimate</strong>?
          There's no time limit and nothing is saved.
        </p>
      </div>

      {error && <p className="feedback feedback-wrong narrow" role="alert">{error}</p>}
      {!questions && !error && <p className="lead">Loading questions…</p>}
      {questions?.length === 0 && <p className="card narrow">No quiz questions have been added yet.</p>}

      {questions?.length > 0 && (
        <form onSubmit={handleSubmit}>
          <ol className="quiz-list">
            {questions.map((q, index) => (
              <li className="question" key={q.id}>
                <fieldset>
                  <legend>Question {index + 1} of {questions.length}</legend>
                  <div className="scenario">{q.scenario}</div>
                  <div className="answer-options">
                    {[['scam', 'This is a scam'], ['legit', 'This is legitimate']].map(([value, label]) => (
                      <label className="choice" key={value}>
                        <input
                          type="radio"
                          name={`q${q.id}`}
                          value={value}
                          required
                          checked={answers[q.id] === value}
                          onChange={() => setAnswers((a) => ({ ...a, [q.id]: value }))}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </li>
            ))}
          </ol>
          <div className="form-actions">
            <button type="submit" className="btn" disabled={pending}>See my results</button>
            <span className="help-text">{Object.keys(answers).length} of {questions.length} answered</span>
          </div>
        </form>
      )}
    </>
  );
}
