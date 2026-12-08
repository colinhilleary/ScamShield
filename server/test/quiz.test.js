import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';

import { openDb } from '../src/db.js';
import { QUIZ_QUESTIONS, QUIZ_TOPICS } from '../src/seed/quizQuestions.js';
import { buildReport, chooseNextQuestion, QUIZ_LENGTH } from '../src/services/quiz.js';
import { startTestServer } from './helpers.js';

const pool = () => openDb(':memory:')
  .prepare('SELECT id, topic, difficulty, is_scam, scenario, explanation FROM quiz_questions ORDER BY position, id')
  .all();

/** Take the whole quiz with chooseNextQuestion, answering each question with `isRight(question)`. */
function playThrough(questions, isRight, random = Math.random) {
  const history = [];
  for (let next = chooseNextQuestion(questions, history, random); next; next = chooseNextQuestion(questions, history, random)) {
    history.push({ question: next, correct: isRight(next) });
  }
  return history;
}

describe('quiz question pool', () => {
  it('gives every topic easy and hard questions, and both scams and legitimate situations', () => {
    for (const topic of Object.keys(QUIZ_TOPICS)) {
      const questions = QUIZ_QUESTIONS.filter(([t]) => t === topic);
      assert.ok(questions.length >= 4, `${topic} has too few questions`);
      assert.ok(questions.some(([, difficulty]) => difficulty === 1), `${topic} has no easy question`);
      assert.ok(questions.some(([, difficulty]) => difficulty === 3), `${topic} has no hard question`);
      assert.ok(questions.some(([, , isScam]) => isScam) && questions.some(([, , isScam]) => !isScam),
        `${topic} needs both scams and legitimate examples`);
    }
  });

  it('only uses topics that have advice', () => {
    for (const [topic] of QUIZ_QUESTIONS) assert.ok(QUIZ_TOPICS[topic]?.tip, `no tip for ${topic}`);
  });

  it('replaces the old quiz in an existing database, and leaves an up-to-date one alone', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-')), 'old.sqlite');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE quiz_questions (id INTEGER PRIMARY KEY AUTOINCREMENT, scenario TEXT NOT NULL,
      is_scam INTEGER NOT NULL, explanation TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
      INSERT INTO quiz_questions (scenario, is_scam, explanation, position) VALUES ('An old question', 1, 'Old', 1);`);
    old.close();

    const upgraded = openDb(file);
    const rows = upgraded.prepare('SELECT id, topic, scenario FROM quiz_questions ORDER BY position').all();
    assert.equal(rows.length, QUIZ_QUESTIONS.length);
    assert.ok(rows.every((row) => row.topic));
    assert.ok(!rows.some((row) => row.scenario === 'An old question'));
    upgraded.close();

    const reopened = openDb(file);
    assert.deepEqual(reopened.prepare('SELECT id FROM quiz_questions ORDER BY position').all().map((r) => r.id),
      rows.map((r) => r.id));
    reopened.close();
  });
});

describe('choosing the next question', () => {
  it('asks QUIZ_LENGTH questions with no repeats', () => {
    const history = playThrough(pool(), () => true);
    assert.equal(history.length, QUIZ_LENGTH);
    assert.equal(new Set(history.map(({ question }) => question.id)).size, QUIZ_LENGTH);
  });

  it('covers every topic before repeating one', () => {
    const topicCount = Object.keys(QUIZ_TOPICS).length;
    for (let run = 0; run < 20; run += 1) {
      const history = playThrough(pool(), () => Math.random() < 0.5);
      const firstTopics = history.slice(0, topicCount).map(({ question }) => question.topic);
      assert.equal(new Set(firstTopics).size, topicCount);
    }
  });

  it('starts each topic at medium difficulty', () => {
    const history = playThrough(pool(), () => true);
    const topicCount = Object.keys(QUIZ_TOPICS).length;
    for (const { question } of history.slice(0, topicCount)) assert.equal(question.difficulty, 2);
  });

  it('asks more about the topic someone gets wrong, and makes it easier', () => {
    for (let run = 0; run < 20; run += 1) {
      const history = playThrough(pool(), (question) => question.topic !== 'malware');
      const malware = history.filter(({ question }) => question.topic === 'malware');
      assert.ok(malware.length >= 3, `only ${malware.length} malware questions`);
      assert.ok(malware[1].question.difficulty < malware[0].question.difficulty);
    }
  });

  it('makes a topic harder after a right answer', () => {
    const history = playThrough(pool(), () => true);
    const byTopic = Object.groupBy(history, ({ question }) => question.topic);
    for (const answers of Object.values(byTopic)) {
      if (answers.length > 1) assert.ok(answers[1].question.difficulty > answers[0].question.difficulty);
    }
  });

  it('stops when the pool runs out', () => {
    const tiny = pool().slice(0, 3);
    assert.equal(playThrough(tiny, () => true).length, 3);
  });
});

describe('the report', () => {
  it('names what someone is good at and what to work on, with tips', () => {
    const history = playThrough(pool(), (question) => question.topic !== 'malware');
    const report = buildReport(history);
    assert.equal(report.total, QUIZ_LENGTH);
    assert.equal(report.topics[0].id, 'malware'); // weakest first
    assert.equal(report.toWorkOn.length, 1);
    assert.equal(report.toWorkOn[0].id, 'malware');
    assert.equal(report.toWorkOn[0].tip, QUIZ_TOPICS.malware.tip);
    assert.ok(report.toWorkOn[0].missed.length >= 1);
    assert.ok(report.strengths.some((topic) => topic.id === 'phishing'));
    assert.match(report.summary, /did well on most topics/i);
    assert.match(report.summary, /malware and trojan horses caught you out/i);
  });

  it('names the strengths when there are only a few', () => {
    const history = playThrough(pool(), (question) => ['phishing', 'romance'].includes(question.topic));
    assert.match(buildReport(history).summary, /good at spotting (phishing emails and texts and romance|romance and friendship scams and phishing)/i);
  });

  it('says so when every topic went well', () => {
    const report = buildReport(playThrough(pool(), () => true));
    assert.equal(report.toWorkOn.length, 0);
    assert.match(report.summary, /did well on every topic/);
  });

  it('is encouraging when every topic went badly', () => {
    const report = buildReport(playThrough(pool(), () => false));
    assert.equal(report.score, 0);
    assert.equal(report.strengths.length, 0);
    assert.match(report.summary, /this is normal/);
  });
});

describe('quiz API', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  const rightAnswer = (id) => (t.db.prepare('SELECT is_scam FROM quiz_questions WHERE id = ?').get(id).is_scam ? 'scam' : 'legit');
  const wrongAnswer = (id) => (rightAnswer(id) === 'scam' ? 'legit' : 'scam');

  it('lists the topics without any questions', async () => {
    const { status, body } = await t.client().get('/api/quiz/questions');
    assert.equal(status, 200);
    assert.equal(body.length, QUIZ_LENGTH);
    assert.deepEqual(body.topics.map((topic) => topic.id).sort(), Object.keys(QUIZ_TOPICS).sort());
  });

  it('runs a whole quiz, one question at a time, ending in a report', async () => {
    const c = t.client();
    const answers = [];
    let res = await c.post('/api/quiz/next', { answers });
    assert.equal(res.status, 200);
    assert.equal(res.body.last, null);
    while (!res.body.done) {
      const { next } = res.body;
      assert.equal(next.number, answers.length + 1);
      assert.deepEqual(Object.keys(next).sort(), ['id', 'number', 'scenario']); // no answer leaked
      const answer = answers.length % 3 === 0 ? wrongAnswer(next.id) : rightAnswer(next.id);
      answers.push({ id: next.id, answer });
      res = await c.post('/api/quiz/next', { answers });
      assert.equal(res.body.last.id, next.id);
      assert.equal(res.body.last.correct, answer === rightAnswer(next.id));
      assert.ok(res.body.last.explanation);
    }
    assert.equal(answers.length, QUIZ_LENGTH);
    assert.equal(res.body.report.total, QUIZ_LENGTH);
    assert.equal(res.body.report.score, answers.filter((a) => a.answer === rightAnswer(a.id)).length);
    assert.equal(res.body.review.length, QUIZ_LENGTH);
    assert.ok(res.body.report.summary);
  });

  it('rejects answers it did not ask for', async () => {
    const c = t.client();
    const [first] = t.db.prepare('SELECT id FROM quiz_questions').all();
    assert.equal((await c.post('/api/quiz/next', { answers: [{ id: 999999, answer: 'scam' }] })).status, 400);
    assert.equal((await c.post('/api/quiz/next', { answers: [{ id: first.id, answer: 'maybe' }] })).status, 400);
    assert.equal((await c.post('/api/quiz/next', {
      answers: [{ id: first.id, answer: 'scam' }, { id: first.id, answer: 'legit' }],
    })).status, 400);
    assert.equal((await c.post('/api/quiz/next', { answers: 'nope' })).status, 400);
  });
});

describe('spreading follow-up questions', () => {
  it('gives every weak topic a second question before any gets a third', () => {
    const weak = new Set(['family', 'impostors']);
    for (let run = 0; run < 20; run += 1) {
      const history = playThrough(pool(), (question) => !weak.has(question.topic));
      const count = (topic) => history.filter(({ question }) => question.topic === topic).length;
      assert.ok(count('family') >= 2 && count('impostors') >= 2, `family ${count('family')}, impostors ${count('impostors')}`);
      assert.ok(Math.abs(count('family') - count('impostors')) <= 1);
    }
  });
});
