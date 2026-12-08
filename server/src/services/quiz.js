/**
 * The adaptive scam quiz. Questions come one at a time from a pool sorted into topics (seed/quizQuestions.js),
 * and each next question depends on the answers so far:
 *   1. First, one question from every topic, to see where someone stands.
 *   2. Then more questions from the topics they got wrong, so the report is based on more than one answer.
 *      After a wrong answer the next one in that topic is easier; after a right one, harder.
 * At the end, the report says which topics they are good at and which to work on, with advice for each.
 *
 * Nothing is stored: the client sends back every answer so far, and the server works out the rest from those.
 */
import { QUIZ_TOPICS } from '../seed/quizQuestions.js';

export const QUIZ_LENGTH = 10;

// A topic counts as a strength at or above this share of right answers, and needs work below WEAK_RATIO.
const STRONG_RATIO = 0.75;
const WEAK_RATIO = 0.5;

/** Right/wrong counts per topic for the answers given so far. */
function topicStats(history) {
  const stats = new Map();
  for (const { question, correct } of history) {
    const topic = stats.get(question.topic) ?? { asked: 0, right: 0, wrong: 0, last: null };
    topic.asked += 1;
    if (correct) topic.right += 1;
    else topic.wrong += 1;
    topic.last = { difficulty: question.difficulty, correct };
    stats.set(question.topic, topic);
  }
  return stats;
}

const pickRandom = (items, random) => items[Math.floor(random() * items.length)];

/** The difficulty to aim for next in a topic: start in the middle, then step up after a right answer, down after a wrong one. */
function targetDifficulty(stat) {
  if (!stat?.last) return 2;
  const step = stat.last.correct ? 1 : -1;
  return Math.min(3, Math.max(1, stat.last.difficulty + step));
}

/**
 * How much a topic needs another question. Topics with the most wrong answers come first, but each question
 * already asked counts against a topic, so every weak topic gets a second look before any gets a third.
 */
function topicPriority(stat, isLastTopic) {
  return stat.wrong / stat.asked - stat.asked * 0.3 - (isLastTopic ? 0.25 : 0);
}

/**
 * Choose the next question, or null when the quiz is over.
 * @param {object[]} pool      every question: { id, topic, difficulty, ... }
 * @param {object[]} history   the answers so far, in order: { question, correct }
 * @param {() => number} [random]  for tests; picks between equally good choices
 */
export function chooseNextQuestion(pool, history, random = Math.random) {
  if (history.length >= QUIZ_LENGTH) return null;
  const used = new Set(history.map(({ question }) => question.id));
  const unused = pool.filter((question) => !used.has(question.id));
  if (unused.length === 0) return null;

  const stats = topicStats(history);
  const lastTopic = history.at(-1)?.question.topic;
  const openTopics = [...new Set(unused.map((question) => question.topic))];

  // Phase 1: every topic once.
  const unseen = openTopics.filter((topic) => !stats.has(topic));
  let topic;
  if (unseen.length > 0) {
    topic = pickRandom(unseen, random);
  } else {
    // Phase 2: the topics that most need another look.
    const ranked = openTopics.map((name) => ({ name, priority: topicPriority(stats.get(name), name === lastTopic) }));
    const best = Math.max(...ranked.map((item) => item.priority));
    topic = pickRandom(ranked.filter((item) => item.priority === best).map((item) => item.name), random);
  }

  const candidates = unused.filter((question) => question.topic === topic);
  const target = targetDifficulty(stats.get(topic));
  const closest = Math.min(...candidates.map((question) => Math.abs(question.difficulty - target)));
  return pickRandom(candidates.filter((question) => Math.abs(question.difficulty - target) === closest), random);
}

/** How someone did on one topic. */
function topicLevel(right, asked) {
  const ratio = right / asked;
  if (ratio >= STRONG_RATIO) return 'strong';
  if (ratio < WEAK_RATIO) return 'needs_work';
  return 'okay';
}

const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The end-of-quiz report: score, how each topic went, and what to work on. */
export function buildReport(history) {
  const stats = topicStats(history);
  const topics = [...stats.entries()].map(([id, stat]) => ({
    id,
    label: QUIZ_TOPICS[id]?.label ?? id,
    right: stat.right,
    asked: stat.asked,
    level: topicLevel(stat.right, stat.asked),
  }));
  // Weakest first, so "what to work on" leads.
  const order = { needs_work: 0, okay: 1, strong: 2 };
  topics.sort((a, b) => order[a.level] - order[b.level] || a.right / a.asked - b.right / b.asked);

  const strengths = topics.filter((topic) => topic.level === 'strong');
  const toWorkOn = topics.filter((topic) => topic.level !== 'strong').map((topic) => ({
    ...topic,
    tip: QUIZ_TOPICS[topic.id]?.tip ?? '',
    missed: history
      .filter(({ question, correct }) => question.topic === topic.id && !correct)
      .map(({ question }) => ({ scenario: question.scenario, isScam: question.is_scam === 1, explanation: question.explanation })),
  }));

  const lower = (items) => joinNames(items.map((topic) => topic.label.toLowerCase()));
  let summary;
  if (toWorkOn.length === 0) {
    summary = `You did well on every topic: ${lower(strengths)}. You'd be very hard to fool.`;
  } else if (strengths.length === 0) {
    summary = `Scams are designed to look real, so this is normal. Start with ${lower(toWorkOn.slice(0, 2))}: the tips below show what to look for.`;
  } else if (strengths.length > 2) {
    summary = `You did well on most topics, but ${lower(toWorkOn)} caught you out. Here's what to work on.`;
  } else {
    summary = `You're good at spotting ${lower(strengths)}, but ${lower(toWorkOn)} caught you out. Here's what to work on.`;
  }

  const score = history.filter(({ correct }) => correct).length;
  return { score, total: history.length, summary, topics, strengths, toWorkOn };
}
