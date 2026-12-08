import { Router } from 'express';

import { QUIZ_TOPICS } from '../seed/quizQuestions.js';
import { buildReport, chooseNextQuestion, QUIZ_LENGTH } from '../services/quiz.js';

const ANSWERS = new Set(['scam', 'legit']);

/** The question as the quiz-taker sees it, before answering: no answer or explanation. */
const asked = (question, number) => ({
  id: question.id,
  number,
  scenario: question.scenario,
});

/** Feedback on one answered question. */
const feedback = ({ question, answer, correct }) => ({
  id: question.id,
  scenario: question.scenario,
  answer,
  correct,
  isScam: question.is_scam === 1,
  explanation: question.explanation,
  topic: QUIZ_TOPICS[question.topic]?.label ?? question.topic,
});

export function quizRoutes({ db, random = Math.random }) {
  const router = Router();
  const listPool = db.prepare(
    'SELECT id, topic, difficulty, is_scam, scenario, explanation FROM quiz_questions ORDER BY position, id',
  );

  // What the quiz covers, for the start screen. Questions themselves come one at a time from /next.
  router.get('/questions', (_req, res) => {
    const topics = [...new Set(listPool.all().map((question) => question.topic))]
      .map((id) => ({ id, label: QUIZ_TOPICS[id]?.label ?? id }));
    res.json({ length: QUIZ_LENGTH, topics });
  });

  // Send every answer so far, in order: { answers: [{ id, answer: 'scam' | 'legit' }] }. An empty list starts
  // the quiz. The reply has feedback on the last answer, then either the next question or the final report.
  router.post('/next', (req, res) => {
    const answers = req.body?.answers ?? [];
    if (!Array.isArray(answers) || answers.length > QUIZ_LENGTH) {
      return res.status(400).json({ error: 'Invalid quiz answers.' });
    }

    const pool = listPool.all();
    const byId = new Map(pool.map((question) => [question.id, question]));
    const history = [];
    const seen = new Set();
    for (const item of answers) {
      const question = byId.get(item?.id);
      if (!question || seen.has(question.id) || !ANSWERS.has(item.answer)) {
        return res.status(400).json({ error: 'Invalid quiz answers. Please start the quiz again.' });
      }
      seen.add(question.id);
      history.push({ question, answer: item.answer, correct: (item.answer === 'scam') === (question.is_scam === 1) });
    }

    const last = history.length ? feedback(history.at(-1)) : null;
    const next = chooseNextQuestion(pool, history, random);
    const total = Math.min(QUIZ_LENGTH, pool.length);
    if (next) {
      return res.json({ last, next: asked(next, history.length + 1), total, done: false });
    }
    res.json({
      last,
      next: null,
      total,
      done: true,
      report: buildReport(history),
      review: history.map(feedback),
    });
  });

  return router;
}
