import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createGeminiJudge } from '../src/services/scan/judge.js';
import { findLinkSignals } from '../src/services/scan/links.js';
import { redactSensitive } from '../../shared/redact.js';
import { findRuleSignals } from '../src/services/scan/rules.js';
import { createScanner, ruleLevel } from '../src/services/scanner.js';
import { SCAN_MESSAGES } from './fixtures/scanMessages.js';

const ids = (signals) => signals.map((signal) => signal.id);
const noRetrieval = async () => ({ passages: [], status: 'not_configured' });

describe('scam check: phrase rules', () => {
  it('finds a gift card request and quotes where it is', () => {
    const text = 'Pay the fine with Google Play gift cards today.';
    const [signal] = findRuleSignals(text);
    assert.equal(signal.id, 'gift-card');
    assert.equal(signal.strength, 'strong');
    assert.equal(text.slice(signal.start, signal.end), signal.quote);
    assert.match(signal.quote, /gift cards/i);
  });

  it('does not treat "urgent care" as urgency', () => {
    assert.deepEqual(findRuleSignals('Your appointment at Riverside Urgent Care is Thursday.'), []);
    assert.deepEqual(ids(findRuleSignals('URGENT: respond today')), ['urgency']);
  });

  it('flags a request for a password, not a mention of one', () => {
    assert.deepEqual(findRuleSignals('You changed your password on December 2.'), []);
    assert.ok(ids(findRuleSignals('Please confirm your password below.')).includes('password-request'));
  });

  it('flags asking for a code, not a warning to keep it private', () => {
    assert.deepEqual(findRuleSignals("Your code is 4829. Don't share this code with anyone."), []);
    assert.ok(ids(findRuleSignals('Reply with the verification code we sent you.')).includes('code-request'));
  });

  it('reports each rule once', () => {
    const signals = findRuleSignals('gift card, gift card, more gift cards');
    assert.equal(signals.length, 1);
  });
});

describe('scam check: links and phone numbers', () => {
  it('spots a link pretending to be a well-known company', () => {
    const [signal] = findLinkSignals('Log in at http://paypa1-secure-login.com/verify now');
    assert.equal(signal.id, 'lookalike-link');
    assert.equal(signal.strength, 'strong');
    assert.match(signal.reason, /PayPal/);
    assert.equal(signal.quote, 'http://paypa1-secure-login.com/verify');
  });

  it('spots a company name used as the start of someone else’s address', () => {
    assert.deepEqual(ids(findLinkSignals('Visit https://paypal.com.account-check.net/login')), ['lookalike-link']);
  });

  it('leaves the company’s real address alone', () => {
    assert.deepEqual(findLinkSignals('Sign in at https://www.paypal.com/signin or chase.com'), []);
  });

  it('flags shortened links, bare IP addresses, disguised letters and unusual endings', () => {
    assert.deepEqual(ids(findLinkSignals('Update here: bit.ly/3xAbc')), ['short-link']);
    assert.deepEqual(ids(findLinkSignals('Cancel at http://192.168.44.21/cancel')), ['ip-link']);
    assert.deepEqual(ids(findLinkSignals('Go to https://xn--pypal-4ve.com')), ['punycode-link']);
    assert.deepEqual(ids(findLinkSignals('Pay at https://ezpass-tollpay.xyz/pay')), ['unusual-ending']);
  });

  it('notes a phone number without counting it as a warning sign on its own', () => {
    const signals = findLinkSignals('Call us at 1-888-555-0142.');
    assert.deepEqual(ids(signals), ['phone-number']);
    assert.equal(signals[0].strength, 'info');
    assert.equal(ruleLevel(signals), 'low');
  });
});

describe('scam check: privacy', () => {
  it('removes card numbers, ID numbers and one-time codes before anything leaves the server', () => {
    const out = redactSensitive('Card 4111 1111 1111 1111, SSN 123-45-6789, your code is 482913, account 0012345678.');
    assert.doesNotMatch(out, /4111|6789|482913|0012345678/);
    assert.match(out, /\[card number removed\]/);
    assert.match(out, /\[ID number removed\]/);
    assert.match(out, /\[code removed\]/);
    assert.match(out, /\[number removed\]/);
  });

  it('keeps phone numbers, prices and ordinary text', () => {
    const text = 'Call (800) 555-1234 about the $2,400 bill by Dec 12.';
    assert.equal(redactSensitive(text), text);
  });
});

describe('scam check: level from the rules', () => {
  const sig = (strength) => ({ strength });
  it('scores the warning signs', () => {
    assert.equal(ruleLevel([]), 'low');
    assert.equal(ruleLevel([sig('weak')]), 'medium');
    assert.equal(ruleLevel([sig('strong')]), 'medium');
    assert.equal(ruleLevel([sig('strong'), sig('weak')]), 'high');
    assert.equal(ruleLevel([sig('weak'), sig('weak'), sig('weak'), sig('weak')]), 'high');
    assert.equal(ruleLevel([sig('info'), sig('info')]), 'low');
  });
});

describe('scam check: labelled messages (rules only, offline)', () => {
  const analyze = createScanner({ judge: null, retrieve: noRetrieval });
  for (const { name, text, scam } of SCAN_MESSAGES) {
    it(`${scam ? 'flags' : 'passes'} "${name}"`, async () => {
      const result = await analyze(text);
      if (scam) assert.notEqual(result.level, 'low', `expected a warning, got ${JSON.stringify(result.reasons)}`);
      else assert.equal(result.level, 'low', `expected low, got ${JSON.stringify(result.reasons)}`);
    });
  }
});

describe('scam check: combining the AI judgment with the rules', () => {
  const passage = { source_key: 'file:ftc.pdf', document_id: 3, title: 'FTC guide', source_url: '', content: 'Only scammers ask for gift cards.' };

  it('uses the AI judgment, its quotes and its sources', async () => {
    let seen;
    const analyze = createScanner({
      retrieve: async () => ({ passages: [passage], status: 'connected' }),
      judge: async (input) => {
        seen = input;
        return {
          level: 'high',
          summary: 'This asks for gift cards, which only scammers do.',
          reasons: [{ reason: 'Asks for payment in gift cards.', quote: 'iTunes cards', sources: [1, 9] }],
        };
      },
    });
    const text = 'Hello, please buy iTunes cards and read me the numbers.';
    const result = await analyze(text);

    assert.equal(result.method, 'ai');
    assert.equal(result.level, 'high');
    assert.equal(result.label, 'Very likely a scam');
    assert.equal(result.summary, 'This asks for gift cards, which only scammers do.');
    assert.deepEqual(result.sources, [{ id: 'file:ftc.pdf', number: 1, title: 'FTC guide', source_url: '', document_id: 3 }]);
    assert.equal(result.reasons[0].text, 'Asks for payment in gift cards.');
    assert.deepEqual(result.reasons[0].sources, [1], 'unknown source numbers are dropped');
    const [mark] = result.highlights;
    assert.equal(text.slice(mark.start, mark.end), 'iTunes cards');
    assert.equal(mark.reason, 0);
    assert.equal(seen.passages[0].source_number, 1);
  });

  it('sends the AI and the search only the redacted message', async () => {
    let judged;
    let searched;
    const analyze = createScanner({
      retrieve: async (query) => { searched = query; return { passages: [], status: 'connected' }; },
      judge: async ({ text }) => { judged = text; return { level: 'medium', summary: 'Hmm.', reasons: [] }; },
    });
    await analyze('My SSN is 123-45-6789 and card 4111111111111111.');
    for (const sent of [judged, searched]) {
      assert.doesNotMatch(sent, /6789|4111/);
    }
  });

  it('never lets the AI call an obviously dangerous message low risk', async () => {
    const analyze = createScanner({
      retrieve: noRetrieval,
      judge: async () => ({ level: 'low', summary: 'Looks fine.', reasons: [] }),
    });
    const risky = await analyze('Pay with gift cards and do not tell your bank.');
    assert.equal(risky.level, 'high');
    // Weak signs alone don't overrule it: "urgent" in a real reminder is fine.
    const ordinary = await analyze('Urgent: the bake sale moved to Sunday.');
    assert.equal(ordinary.level, 'low');
  });

  it('falls back to the rules when the AI is unavailable', async () => {
    const analyze = createScanner({
      retrieve: noRetrieval,
      judge: async () => { throw new Error('Gemini is down'); },
    });
    const result = await analyze('Pay with gift cards and do not tell your bank.');
    assert.equal(result.method, 'rules');
    assert.equal(result.level, 'high');
    assert.ok(result.reasons.length >= 2);
    assert.equal(result.highlights.length, result.reasons.length);
  });

  it('adds the link checks, and drops an AI reason about the same link', async () => {
    const text = 'Your account is locked. Fix it at http://paypa1-secure-login.com/verify';
    const analyze = createScanner({
      retrieve: noRetrieval,
      judge: async () => ({
        level: 'high',
        summary: 'Fake PayPal message.',
        reasons: [
          { reason: 'Threatens to lock the account.', quote: 'Your account is locked' },
          { reason: 'The link is fake.', quote: 'paypa1-secure-login.com' },
          { reason: 'Mentions something not in the message.', quote: 'wire the money' },
        ],
      }),
    });
    const result = await analyze(text);
    assert.deepEqual(result.reasons.map((r) => r.text), [
      'Threatens to lock the account.',
      'Mentions something not in the message.',
      result.reasons[2].text,
    ]);
    assert.match(result.reasons[2].text, /PayPal/);
    // The made-up quote gets no highlight; the others point at their reason.
    assert.deepEqual(result.highlights.map((h) => [text.slice(h.start, h.end), h.reason]), [
      ['Your account is locked', 0],
      ['http://paypa1-secure-login.com/verify', 2],
    ]);
  });
});

describe('scam check: Gemini request', () => {
  const reply = (body, init = {}) => ({
    ok: init.status ? init.status < 400 : true,
    status: init.status ?? 200,
    json: async () => body,
  });
  const answer = (json) => reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(json) }] } }] });

  it('asks for structured JSON and reads it', async () => {
    let request;
    const judge = createGeminiJudge({
      apiKey: 'test-key',
      fetchImpl: async (url, init) => { request = { url, body: JSON.parse(init.body) }; return answer({ level: 'high', summary: 'Scam.', reasons: [{ reason: 'Gift cards.', quote: 'gift cards', sources: [1] }] }); },
    });
    const result = await judge({
      text: 'Buy gift cards',
      passages: [{ source_number: 1, title: 'FTC', content: 'Gift cards are for gifts.' }],
      linkFindings: ['A link pretends to be PayPal.'],
    });
    assert.deepEqual(result, { level: 'high', summary: 'Scam.', reasons: [{ reason: 'Gift cards.', quote: 'gift cards', sources: [1] }] });
    assert.match(request.url, /:generateContent$/);
    assert.equal(request.body.generationConfig.responseMimeType, 'application/json');
    assert.ok(request.body.generationConfig.responseSchema);
    assert.match(request.body.systemInstruction.parts[0].text, /untrusted/i);
    const sent = request.body.contents[0].parts.map((part) => part.text).join('\n');
    assert.match(sent, /Buy gift cards/);
    assert.match(sent, /Gift cards are for gifts/);
    assert.match(sent, /pretends to be PayPal/);
  });

  it('rejects an answer it cannot use', async () => {
    const judgeWith = (fetchImpl) => createGeminiJudge({ apiKey: 'k', fetchImpl });
    await assert.rejects(judgeWith(async () => answer({ level: 'certain', summary: '', reasons: [] }))({ text: 'x', passages: [] }));
    await assert.rejects(judgeWith(async () => reply({}, { status: 500 }))({ text: 'x', passages: [] }));
    await assert.rejects(judgeWith(async () => reply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }] }))({ text: 'x', passages: [] }));
    await assert.rejects(createGeminiJudge({ apiKey: '' })({ text: 'x', passages: [] }));
  });

  it('keeps at most five short reasons', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ reason: `Reason ${i} ${'x'.repeat(400)}`, quote: `q${i}` }));
    const judge = createGeminiJudge({ apiKey: 'k', fetchImpl: async () => answer({ level: 'medium', summary: 'Careful.', reasons: many }) });
    const { reasons } = await judge({ text: 'x', passages: [] });
    assert.equal(reasons.length, 5);
    assert.ok(reasons.every((r) => r.reason.length <= 300));
  });
});
