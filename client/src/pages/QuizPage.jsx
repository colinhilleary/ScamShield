import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useTitle } from '../useTitle.js';

export default function QuizPage() {
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useTitle(results ? 'Quiz Results' : 'Scam Quiz');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/api/quiz/questions')
      .then((data) => !cancelled && setQuestions(data.questions))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      setResults(await api.post('/api/quiz/submit', { answers }));
      window.scrollTo(0, 0);
    } catch (e) {
      setError(errorMessage(e));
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
    return (
      <>
        <h1>Your Results</h1>
        <p className="score">{results.score} out of {results.total} correct</p>

        {results.results.map((r, index) => (
          <div className="question" key={r.id}>
            <fieldset>
              <legend>Question {index + 1}</legend>
              <div className="scenario">{r.scenario}</div>
              <div className={`feedback ${r.correct ? 'feedback-right' : 'feedback-wrong'}`}>
                <strong>{r.correct ? 'Correct.' : r.answered ? 'Not quite.' : 'You skipped this one.'}</strong>{' '}
                This was {r.isScam ? 'a scam' : 'legitimate'}. {r.explanation}
              </div>
            </fieldset>
          </div>
        ))}

        <button type="button" className="btn" onClick={tryAgain}>Try again</button>
      </>
    );
  }

  return (
    <>
      <h1>Scam Quiz</h1>
      <p className="lead">
        Read each message or situation, then choose whether it is a <strong>scam</strong> or{' '}
        <strong>legitimate</strong>. There's no time limit and nothing is saved.
      </p>

      {error && <p className="feedback feedback-wrong" role="alert">{error}</p>}
      {!questions && !error && <p className="lead">Loading questions…</p>}
      {questions?.length === 0 && <p className="card">No quiz questions have been added yet.</p>}

      {questions?.length > 0 && (
        <form onSubmit={handleSubmit}>
          {questions.map((q, index) => (
            <div className="question" key={q.id}>
              <fieldset>
                <legend>Question {index + 1} of {questions.length}</legend>
                <div className="scenario">{q.scenario}</div>
                {[['scam', 'This is a scam'], ['legit', 'This is legitimate']].map(([value, label]) => (
                  <label className="choice" key={value}>
                    <input
                      type="radio"
                      name={`q${q.id}`}
                      value={value}
                      required
                      checked={answers[q.id] === value}
                      onChange={() => setAnswers((a) => ({ ...a, [q.id]: value }))}
                    />{' '}
                    {label}
                  </label>
                ))}
              </fieldset>
            </div>
          ))}
          <button type="submit" className="btn" disabled={pending}>See my results</button>
        </form>
      )}
    </>
  );
}
