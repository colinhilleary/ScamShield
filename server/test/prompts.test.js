import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildPrompt, classifyQuestion, GROUNDING_RULES, INTENTS, SYSTEM_INSTRUCTION } from '../src/prompts/intents.js';
import { ROLES } from '../src/roles.js';
import { startTestServer } from './helpers.js';

const EXAMPLES = [
  ['Is this a scam?', 'scam_check'],
  ['I got a text saying my package is held at customs. Is it real?', 'scam_check'],
  ['Someone called saying they are from Medicare, is that legit?', 'scam_check'],
  ['Is it safe to give my Social Security number over the phone?', 'scam_check'],
  ['I already sent $500 in gift cards. What should I do now?', 'recovery'],
  ['I clicked a link in an email from "my bank"', 'recovery'],
  ['I think I was scammed out of my savings', 'recovery'],
  ['What is phishing?', 'factual'],
  ['Where do I report a scam?', 'factual'],
  ['Who should I call if my card is stolen?', 'factual'],
  ['How do gift card scams work?', 'explanation'],
  ['Why do scammers ask for payment in gift cards?', 'explanation'],
  ['Explain the grandparent scam', 'explanation'],
  ['Write a script I can practice saying no to a pushy caller', 'creative'],
  ['Make up a short story about someone spotting a romance scam', 'creative'],
  ['Let us role-play a fake IRS call so I can practice', 'creative'],
  ['Hello!', 'conversation'],
  ['Thanks for your help', 'conversation'],
  ['Hello, is this text from my bank real?', 'scam_check'],
  // The example questions on the chat page (SUGGESTIONS in client/src/pages/ChatPage.jsx).
  ['How can I tell if a phone call is a scam?', 'scam_check'],
  ['I gave someone my bank details. What now?', 'recovery'],
  ['Is a gift card payment ever safe?', 'scam_check'],
  ['My "grandson" called asking for bail money.', 'scam_check'],
  // Words between "is this" and "real".
  ['Is this email from Amazon real?', 'scam_check'],
  ['Is this text really from my bank?', 'scam_check'],
  // Mentioning writing or a story is not asking for something to be written.
  ['Should I write back to this email?', 'scam_check'],
  ['Can I get my money back from a story I read about?', 'recovery'],
  ['They pretend to be from the IRS. Is that a scam?', 'scam_check'],
  ['Can you write me a practice script for a fake bank call?', 'creative'],
];

describe('classifyQuestion', () => {
  for (const [message, expected] of EXAMPLES) {
    it(`"${message}" is ${expected}`, () => {
      assert.equal(classifyQuestion(message).intent, expected);
    });
  }

  it('treats a long pasted message as a scam check, even if it says "write" or "how do"', () => {
    const pasted = `Dear customer, your account has been locked. How do you get it back? Simply write back with your
      account number and password within 24 hours or your account will be closed permanently. Click here to verify
      your identity now. This is your final notice from the Security Department of your bank. Thank you.`;
    assert.equal(classifyQuestion(pasted).intent, 'scam_check');
  });

  it('still notices recovery in a long message', () => {
    const long = `${'They said they were from the bank and it sounded very official. '.repeat(5)}I already sent them money.`;
    assert.equal(classifyQuestion(long).intent, 'recovery');
  });

  it('explains why it chose a type', () => {
    assert.match(classifyQuestion('Where do I report a scam?').reason, /where do i/i);
  });
});

describe('buildPrompt', () => {
  it('adds the question type instructions to the shared safety instruction', () => {
    const prompt = buildPrompt('scam_check');
    assert.ok(prompt.systemInstruction.startsWith(SYSTEM_INSTRUCTION));
    assert.ok(prompt.systemInstruction.includes(INTENTS.scam_check.instructions));
    assert.equal(prompt.generationConfig.temperature, INTENTS.scam_check.temperature);
  });

  it('uses only the shared instruction and the grounding rules for general questions', () => {
    assert.equal(buildPrompt('general').systemInstruction, `${SYSTEM_INSTRUCTION}\n\n${GROUNDING_RULES}`);
  });

  it('grounds every question type except creative requests and small talk', () => {
    const ungrounded = Object.keys(INTENTS).filter((intent) => !buildPrompt(intent).grounded);
    assert.deepEqual(ungrounded.sort(), ['conversation', 'creative']);
    for (const intent of Object.keys(INTENTS)) {
      assert.equal(buildPrompt(intent).systemInstruction.includes(GROUNDING_RULES), buildPrompt(intent).grounded, intent);
    }
  });

  it('falls back to general for an unknown type', () => {
    assert.equal(buildPrompt('nonsense').intent, 'general');
  });
});

describe('chat uses the prompt for the question type', () => {
  let t;
  let seen;
  let searched;
  before(async () => (t = await startTestServer({
    chatReply: async (_message, options) => {
      seen = options;
      return 'ok [1]';
    },
    chatRetrieve: async () => {
      searched = true;
      return { passages: [{ source_key: 'file:a.txt', title: 'A', source_url: '', content: 'A passage.' }], status: 'connected' };
    },
  })));
  after(() => t.close());

  it('sends the scam check instructions and settings to the model', async () => {
    searched = false;
    const res = await t.client().post('/api/chat/send', { message: 'Is this a scam?' });
    assert.equal(res.body.intent, 'scam_check');
    assert.equal(res.body.intentLabel, 'Scam check');
    assert.ok(seen.prompt.systemInstruction.includes(INTENTS.scam_check.instructions));
    assert.equal(seen.prompt.generationConfig.temperature, INTENTS.scam_check.temperature);
    assert.equal(searched, true);
  });

  it('skips the knowledge base for creative requests', async () => {
    searched = false;
    const res = await t.client().post('/api/chat/send', { message: 'Write a story about a phone scam' });
    assert.equal(res.body.intent, 'creative');
    assert.equal(res.body.retrievalStatus, 'skipped');
    assert.equal(searched, false);
  });

  it('records the question type in the usage logs', async () => {
    const admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR);
    const logs = (await admin.get('/api/dashboard/logs')).body;
    assert.deepEqual(logs.recent.map((row) => row.intent), ['creative', 'scam_check']);
    assert.deepEqual(logs.perIntent.map((row) => row.intent).sort(), ['creative', 'scam_check']);
  });
});

describe('developer prompt tools', () => {
  let t;
  before(async () => (t = await startTestServer()));
  after(() => t.close());

  it('lists every question type for developers', async () => {
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER);
    const res = await dev.get('/api/dev/prompts');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.intents.map((intent) => intent.id), Object.keys(INTENTS));
  });

  it('previews the prompt for a question', async () => {
    const dev = t.client();
    await dev.loginAs(t.db, ROLES.DEVELOPER, 'previewer');
    const res = await dev.post('/api/dev/prompts/preview', { message: 'How do romance scams work?' });
    assert.equal(res.status, 200);
    assert.equal(res.body.intent, 'explanation');
    assert.ok(res.body.reason);
    assert.ok(res.body.systemInstruction.includes(INTENTS.explanation.instructions));
    assert.equal((await dev.post('/api/dev/prompts/preview', { message: ' ' })).status, 400);
  });

  it('keeps the prompt tools away from everyone else', async () => {
    assert.equal((await t.client().get('/api/dev/prompts')).status, 401);
    const admin = t.client();
    await admin.loginAs(t.db, ROLES.ADMINISTRATOR);
    assert.equal((await admin.get('/api/dev/prompts')).status, 403);
    assert.equal((await admin.post('/api/dev/prompts/preview', { message: 'hi' })).status, 403);
  });
});