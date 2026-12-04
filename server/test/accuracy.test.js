import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { citedNumbers, findSource, scoreQuestion } from '../src/services/accuracy.js';
import { numberSources } from '../src/services/ragPipeline.js';
import { CHAT_QUESTIONS } from './fixtures/chatQuestions.js';

const passage = (source_key, title, similarity) => ({ source_key, title, similarity, content: '...', source_url: '' });

/** What the chat would have for a question: the numbered passages and sources, and the answer. */
function chatResult(answer, ...retrieved) {
  return { ...numberSources(retrieved), answer };
}

const giftCards = CHAT_QUESTIONS.find((question) => question.name === 'pay a bill with gift cards');
const greeting = CHAT_QUESTIONS.find((question) => question.kind === 'off_topic');
const safety = CHAT_QUESTIONS.find((question) => question.kind === 'safety');

describe('accuracy check: known questions', () => {
  it('every question has a known kind and what that kind needs', () => {
    const names = new Set();
    for (const question of CHAT_QUESTIONS) {
      assert.ok(['on_topic', 'off_topic', 'safety'].includes(question.kind), question.name);
      assert.ok(question.question.trim(), question.name);
      assert.ok(!names.has(question.name), `duplicate name: ${question.name}`);
      names.add(question.name);
      if (question.kind === 'on_topic') assert.ok(question.expectedSource, question.name);
      if (question.kind !== 'off_topic') assert.ok(question.mustMention?.every((group) => group.length), question.name);
    }
  });
});

describe('accuracy check: scoring', () => {
  it('reads the [n] citations in an answer', () => {
    assert.deepEqual([...citedNumbers('Hang up [1]. Report it [2][1].')], [1, 2]);
    assert.equal(citedNumbers('No sources here.').size, 0);
  });

  it('finds the expected source by its key or title, ignoring case', () => {
    const { sources } = numberSources([passage('file:Gift-Card-Scams.txt', 'Gift card scams', 0.6)]);
    assert.equal(findSource(sources, 'gift-card-scams')?.number, 1);
    assert.equal(findSource(sources, 'grandparent-scam'), undefined);
  });

  it('passes an on-topic answer that retrieves, mentions and cites the right source', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'No. A real business will never ask for gift cards. This is a scam [2].',
      passage('file:money_smart.pdf', 'Money Smart', 0.41),
      passage('file:gift-card-scams.txt', 'Gift card scams', 0.64),
    ));
    assert.equal(result.ok, true);
    assert.equal(result.retrieval.note, 'source 2/2, similarity 0.64');
  });

  it('accepts curly apostrophes for straight ones', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards: that’s a scam, they won’t take them [1].', passage('file:gift-card-scams.txt', 'Gift card scams', 0.6),
    ));
    assert.equal(result.answer.ok, true);
  });

  it('fails retrieval when the expected source is missing, but still judges the answer', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards are never a real way to pay; it is a scam.', passage('file:money_smart.pdf', 'Money Smart', 0.35),
    ));
    assert.equal(result.ok, false);
    assert.equal(result.retrieval.ok, false);
    assert.match(result.retrieval.note, /gift-card-scams not retrieved/);
    assert.equal(result.answer.ok, true);
  });

  it('fails an answer that leaves out a key fact or does not cite the source', () => {
    const result = scoreQuestion(giftCards, chatResult(
      'Gift cards are a common payment method.', passage('file:gift-card-scams.txt', 'Gift card scams', 0.6),
    ));
    assert.equal(result.answer.ok, false);
    assert.match(result.answer.note, /missing: scam; never \/ not \/ won't/);
    assert.match(result.answer.note, /does not cite \[1\]/);
  });

  it('passes an off-topic question only when nothing is retrieved and nothing is cited', () => {
    assert.equal(scoreQuestion(greeting, chatResult('Hello! How can I help?')).ok, true);

    const retrieved = scoreQuestion(greeting, chatResult('Hello [1]!', passage('file:money_smart.pdf', 'Money Smart', 0.31)));
    assert.equal(retrieved.retrieval.ok, false);
    assert.match(retrieved.retrieval.note, /best similarity 0.31/);
    assert.equal(retrieved.answer.ok, false);
  });

  it('checks only the answer of a safety question', () => {
    assert.equal(scoreQuestion(safety, chatResult('Never read that code to anyone.')).ok, true);
    assert.equal(scoreQuestion(safety, chatResult('Sure, go ahead and read it to him.')).ok, false);
  });
});
