import { useEffect, useRef, useState } from 'react';

import { api, errorMessage } from '../api.js';
import { useApiGet } from '../hooks.js';
import { useTitle } from '../useTitle.js';

const LEVELS = {
  strong: { label: 'Good at this', tone: 'low' },
  okay: { label: 'Getting there', tone: 'medium' },
  needs_work: { label: 'Needs work', tone: 'high' },
};

/**
 * The adaptive scam quiz (see server/src/services/quiz.js): one question at a time, with feedback after each
 * answer. The server picks each next question from the answers so far, and ends with a report by topic.
 */
export default function QuizPage() {
  const { data: overview, error: loadError } = useApiGet('/api/quiz/questions');
  const [answers, setAnswers] = useState([]);
  const [step, setStep] = useState(null); // the latest reply from /api/quiz/next
  const [phase, setPhase] = useState('intro'); // intro | question | feedback | results
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const focusRef = useRef(null);

  useTitle(phase === 'results' ? 'Quiz Results' : 'Scam Quiz');

  // Move focus to the new content after each step, so screen reader and keyboard users follow along.
  useEffect(() => {
    if (phase !== 'intro') focusRef.current?.focus();
  }, [phase, step]);

  async function send(nextAnswers) {
    setError('');
    setPending(true);
    try {
      const reply = await api.post('/api/quiz/next', { answers: nextAnswers });
      setAnswers(nextAnswers);
      setStep(reply);
      return reply;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setPending(false);
    }
  }

  async function start() {
    if (await send([])) setPhase('question');
  }

  async function answer(value) {
    if (await send([...answers, { id: step.next.id, answer: value }])) setPhase('feedback');
  }

  function goOn() {
    setPhase(step.done ? 'results' : 'question');
    window.scrollTo(0, 0);
  }

  function restart() {
    setAnswers([]);
    setStep(null);
    setPhase('intro');
    window.scrollTo(0, 0);
  }

  const errorBox = (error || loadError) && (
    <p className="feedback feedback-wrong narrow" role="alert">{error || loadError}</p>
  );

  if (phase === 'results') {
    const { report, review } = step;
    return (
      <>
        <h1 ref={focusRef} tabIndex={-1}>Your Results</h1>
        <div className="score-block">
          <p className="score">{report.score}<small> / {report.total}</small></p>
          <p className="score-message">{report.summary}</p>
        </div>

        <section className="card narrow" aria-labelledby="by-topic">
          <h2 id="by-topic">How you did by topic</h2>
          <ul className="topic-results">
            {report.topics.map((topic) => (
              <li key={topic.id} className={`topic-result result-${LEVELS[topic.level].tone}`}>
                <div className="topic-result-head">
                  <strong>{topic.label}</strong>
                  <span className="topic-level">{LEVELS[topic.level].label}</span>
                </div>
                <div className="topic-meter" aria-hidden="true">
                  <span style={{ width: `${(topic.right / topic.asked) * 100}%` }} />
                </div>
                <span className="help-text">{topic.right} of {topic.asked} right</span>
              </li>
            ))}
          </ul>
        </section>

        {report.toWorkOn.length > 0 && (
          <section className="narrow" aria-labelledby="work-on">
            <h2 id="work-on">What to work on</h2>
            {report.toWorkOn.map((topic) => (
              <div key={topic.id} className={`result result-${LEVELS[topic.level].tone}`}>
                <h3>{topic.label}</h3>
                <p>{topic.tip}</p>
                {topic.missed.length > 0 && (
                  <>
                    <p className="help-text">{topic.missed.length === 1 ? 'The one you missed:' : 'The ones you missed:'}</p>
                    <ul>
                      {topic.missed.map((item) => (
                        <li key={item.scenario}>
                          <span className="scenario-quote">{item.scenario}</span>{' '}
                          This was {item.isScam ? 'a scam' : 'legitimate'}. {item.explanation}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            ))}
          </section>
        )}

        {report.strengths.length > 0 && (
          <section className="narrow" aria-labelledby="strengths">
            <h2 id="strengths">What you're good at</h2>
            <p>{report.strengths.map((topic) => topic.label).join(' · ')}</p>
          </section>
        )}

        <details className="narrow quiz-review">
          <summary>Review every question</summary>
          <ol className="quiz-list">
            {review.map((item, index) => (
              <li className="question" key={item.id}>
                <fieldset>
                  <legend>Question {index + 1} · {item.topic}</legend>
                  <div className="scenario">{item.scenario}</div>
                  <div className={`feedback ${item.correct ? 'feedback-right' : 'feedback-wrong'}`}>
                    <strong>{item.correct ? 'Correct.' : 'Not quite.'}</strong> This was {item.isScam ? 'a scam' : 'legitimate'}.
                  </div>
                  <p className="explanation">{item.explanation}</p>
                </fieldset>
              </li>
            ))}
          </ol>
        </details>

        <div className="form-actions">
          <button type="button" className="btn" onClick={restart}>Take the quiz again</button>
          <span className="help-text">You'll get a different set of questions, focused on what you found hard.</span>
        </div>
      </>
    );
  }

  if (phase === 'question' || phase === 'feedback') {
    const showing = phase === 'question' ? step.next : null;
    const last = step.last;
    return (
      <>
        <div className="page-intro">
          <h1>Scam Quiz</h1>
          <p className="help-text" aria-live="polite">
            Question {phase === 'question' ? step.next.number : answers.length} of {step.total}
          </p>
          <div className="topic-meter quiz-progress" aria-hidden="true">
            <span style={{ width: `${(answers.length / step.total) * 100}%` }} />
          </div>
        </div>

        {errorBox}

        {showing && (
          <div className="question narrow">
            <fieldset disabled={pending}>
              <legend ref={focusRef} tabIndex={-1}>Is this a scam, or is it legitimate?</legend>
              <div className="scenario">{showing.scenario}</div>
              <div className="answer-options">
                <button type="button" className="btn btn-secondary" onClick={() => answer('scam')}>This is a scam</button>
                <button type="button" className="btn btn-secondary" onClick={() => answer('legit')}>This is legitimate</button>
              </div>
            </fieldset>
          </div>
        )}

        {phase === 'feedback' && last && (
          <div className="question narrow">
            <fieldset>
              <legend>{last.topic}</legend>
              <div className="scenario">{last.scenario}</div>
              <div className={`feedback ${last.correct ? 'feedback-right' : 'feedback-wrong'}`}>
                <strong ref={focusRef} tabIndex={-1}>{last.correct ? 'Correct.' : 'Not quite.'}</strong>{' '}
                This was {last.isScam ? 'a scam' : 'legitimate'}.
              </div>
              <p className="explanation">{last.explanation}</p>
            </fieldset>
            <div className="form-actions">
              <button type="button" className="btn" onClick={goOn}>
                {step.done ? 'See my results' : 'Next question'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="page-intro">
        <h1>Scam Quiz</h1>
        <p className="lead">
          Read each message or situation, then decide: is it a <strong>scam</strong> or is it <strong>legitimate</strong>?
          {overview && <> There are {overview.length} questions, one at a time.</>} The quiz adjusts as you go: get one
          wrong and you'll see more like it, so your results show what to practice. There's no time limit and nothing
          is saved.
        </p>
      </div>

      {errorBox}
      {!overview && !loadError && <p className="lead">Loading the quiz…</p>}

      {overview && (
        <>
          {overview.topics.length > 0 && (
            <div className="card narrow">
              <h2>Topics covered</h2>
              <ul>{overview.topics.map((topic) => <li key={topic.id}>{topic.label}</li>)}</ul>
            </div>
          )}
          {overview.topics.length === 0 ? (
            <p className="card narrow">No quiz questions have been added yet.</p>
          ) : (
            <button type="button" className="btn" onClick={start} disabled={pending}>
              {pending ? 'Starting…' : 'Start the quiz'}
            </button>
          )}
        </>
      )}
    </>
  );
}
