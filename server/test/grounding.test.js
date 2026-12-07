// Grounding (End User story: responses grounded in the provided dataset): the helpers the chat route uses.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NOT_FOUND_REPLY, UNAVAILABLE_REPLY, checkCitations, fallbackReply, isSmallTalk } from '../src/services/grounding.js';

describe('isSmallTalk', () => {
  it('recognizes greetings and thanks', () => {
    for (const message of ['Hi', 'hello!', 'Hey there', 'Good morning, ScamShield', 'Thank you so much!', 'ok thanks', 'Thanks for your help', 'Bye']) {
      assert.equal(isSmallTalk(message), true, message);
    }
  });

  it('treats anything with a question in it as a question', () => {
    for (const message of ['Hi, someone called saying they are from the IRS', 'Is this a scam?', 'thanks, what now?', '???']) {
      assert.equal(isSmallTalk(message), false, message);
    }
  });
});

describe('checkCitations', () => {
  it('keeps valid citations and reports them in order, once each', () => {
    assert.deepEqual(checkCitations('A [2]. B [1, 2]. C [2].', 2), { text: 'A [2]. B [1, 2]. C [2].', cited: [2, 1] });
  });

  it('removes citations to sources that were not supplied', () => {
    assert.deepEqual(checkCitations('A [3]. B [1, 4]. C [0].', 2), { text: 'A. B [1]. C.', cited: [1] });
  });

  it('reports no citations for an answer without any', () => {
    assert.deepEqual(checkCitations('Just advice.', 3), { text: 'Just advice.', cited: [] });
  });
});

describe('fallbackReply', () => {
  it('says nothing was found when the search ran, and unavailable otherwise', () => {
    assert.equal(fallbackReply('connected'), NOT_FOUND_REPLY);
    assert.equal(fallbackReply('unavailable'), UNAVAILABLE_REPLY);
    assert.equal(fallbackReply('not_configured'), UNAVAILABLE_REPLY);
  });
});
