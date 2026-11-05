import { Router } from 'express';

export function quizRoutes({ db }) {
  const router = Router();

  // Questions go out without the answers, so they can't be read from the network tab.
  router.get('/questions', (_req, res) => {
    const questions = db.prepare('SELECT id, scenario FROM quiz_questions ORDER BY position, id').all();
    res.json({ questions });
  });

  router.post('/submit', (req, res) => {
    const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
    const rows = db
      .prepare('SELECT id, scenario, is_scam, explanation FROM quiz_questions ORDER BY position, id')
      .all();

    let score = 0;
    const results = rows.map((row) => {
      const answer = answers[row.id];
      const answered = answer === 'scam' || answer === 'legit';
      const isScam = row.is_scam === 1;
      const correct = answered && (answer === 'scam') === isScam;
      if (correct) score += 1;
      return {
        id: row.id,
        scenario: row.scenario,
        isScam,
        explanation: row.explanation,
        answer: answered ? answer : null,
        answered,
        correct,
      };
    });

    res.json({ score, total: rows.length, results });
  });

  return router;
}
