// Developer story 7: cleaning and preprocessing before ingestion. The fixtures mimic what the team's real
// sources looked like when read by FileIngestor and WebPageIngestor (see the notes at the top of preprocess.js).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RawDocument } from '../src/ingestion/Ingestor.js';
import { chunk, prepare } from '../src/ingestion/pipeline.js';
import {
  emptyReport,
  kindOf,
  MIN_PASSAGE_CHARS,
  preprocessDocuments,
  selectPassages,
  UnreadableSourceError,
} from '../src/ingestion/preprocess.js';

const pdf = (pages, fileName = 'guide.pdf') => pages.map((text, i) =>
  new RawDocument(text, 'Guide', { sourceType: 'file_upload', sourceKey: `file:${fileName}`, fileName, page: i + 1 }));
const textFile = (text, fileName = 'notes.txt') =>
  [new RawDocument(text, 'Notes', { sourceType: 'file_upload', sourceKey: `file:${fileName}`, fileName })];
const webPage = (text) =>
  [new RawDocument(text, 'Article', { sourceType: 'web_scrape', sourceKey: 'url:https://example.org/a', url: 'https://example.org/a' })];
const textsOf = (result) => result.documents.map((doc) => doc.text);

const BODY = 'Scammers pretend to be from a government agency you know. They say you owe money or that there is a problem with your account.';

describe('kindOf', () => {
  it('tells PDFs, Markdown, plain text and web pages apart', () => {
    assert.equal(kindOf(pdf(['x'])[0]), 'pdf');
    assert.equal(kindOf(textFile('x', 'a.md')[0]), 'markdown');
    assert.equal(kindOf(textFile('x', 'a.txt')[0]), 'text');
    assert.equal(kindOf(textFile('x', 'README')[0]), 'text');
    assert.equal(kindOf(webPage('x')[0]), 'web');
  });
});

describe('PDF cleaning', () => {
  it('removes a running header repeated on most pages, even with the page number glued on', () => {
    const pages = [1, 2, 3, 4, 5, 6].map((n) => `Money Smart for Older Adults Resource Guide${n + 1}\n${BODY}`);
    const result = preprocessDocuments(pdf(pages));
    assert.ok(textsOf(result).every((text) => text === BODY));
    assert.equal(result.report.repeatedHeaders, 6);
    assert.deepEqual(result.report.examples.repeatedHeaders.slice(0, 2), ['Money Smart for Older Adults Resource Guide2', 'Money Smart for Older Adults Resource Guide3']);
  });

  it('removes footers too, but keeps lines that repeat on only a few pages', () => {
    const pages = [1, 2, 3, 4, 5, 6].map((n) => `${n <= 2 ? 'Important note\n' : ''}${BODY}\nConsumer Financial Protection Bureau | consumerfinance.gov`);
    const result = preprocessDocuments(pdf(pages));
    assert.equal(result.report.repeatedHeaders, 6);
    assert.ok(textsOf(result)[0].startsWith('Important note'));
    assert.ok(textsOf(result).every((text) => !text.includes('consumerfinance.gov')));
  });

  it('removes lines that are only a page number, at the top or bottom of a page', () => {
    const result = preprocessDocuments(pdf([`${BODY}\n12`, `- 13 -\n${BODY}\n12 ways scammers reach you.`]));
    assert.equal(result.report.pageNumbers, 2);
    assert.deepEqual(textsOf(result), [BODY, `${BODY}\n12 ways scammers reach you.`]);
  });

  it('removes a table of contents, including its heading', () => {
    const contents = 'Table of Contents\nChecking In ........................ 4\nGetting Started .................... 5\nInvestment Fraud ................... 21\nAvoiding Telephone and Internet Scams....... 29';
    const result = preprocessDocuments(pdf([contents, BODY]));
    assert.equal(result.report.contentsLines, 5);
    assert.deepEqual(textsOf(result), [BODY]); // the contents page is left empty, so it is dropped
    assert.ok(result.report.examples.contentsLines[0].startsWith('Checking In'));
  });

  it('turns "¡" bullets into list items that stay on their own lines', () => {
    const page = 'Resources from:\n¡ Federal Trade Commission\n¡ Securities and Exchange Commission\n¡ Internal Revenue Service';
    const result = preprocessDocuments(pdf([page]));
    assert.equal(result.report.bullets, 3);
    assert.equal(textsOf(result)[0], 'Resources from:\n- Federal Trade Commission\n- Securities and Exchange Commission\n- Internal Revenue Service');
  });

  it('puts sentences broken across lines back together, keeping headings, lists and paragraph ends', () => {
    const page = [
      'Exploitation by a Fiduciary',
      'A person who is named to manage your money or property is a',
      'fiduciary. He or she must manage your money and property for',
      'your benefit.',
      'Your fiduciary has four basic duties:',
      '1. Act only in your interest',
      '2. Manage your money and property carefully',
      '- Plan for possible loss of your ability to manage your',
      'finances',
      'Watch out for scam-',
      'mers who rush you.',
    ].join('\n');
    const result = preprocessDocuments(pdf([page]));
    assert.equal(textsOf(result)[0], [
      'Exploitation by a Fiduciary',
      'A person who is named to manage your money or property is a fiduciary. He or she must manage your money and property for your benefit.',
      'Your fiduciary has four basic duties:',
      '1. Act only in your interest',
      '2. Manage your money and property carefully',
      '- Plan for possible loss of your ability to manage your finances',
      'Watch out for scammers who rush you.',
    ].join('\n'));
    assert.equal(result.report.linesJoined, 4);
  });

  it('keeps a sentence-case heading on its own line, using how wide the page\'s lines are', () => {
    // Real text from the IRS sample: the heading isn't title-cased, and the PDF has no blank line after it.
    const page = [
      'Tax and government impersonation scams',
      'Scammers often pretend to be from the IRS or another government agency.',
      'They call, text, or email to say you owe back taxes, that a refund is waiting,',
      'or that there is a problem with your account.',
      'What the IRS will and will not do',
      'The IRS first contacts people by mail. It will not call to demand immediate',
      'payment, and it will not ask you to pay with gift cards.',
    ].join('\n');
    assert.equal(textsOf(preprocessDocuments(pdf([page])))[0], [
      'Tax and government impersonation scams',
      'Scammers often pretend to be from the IRS or another government agency.',
      'They call, text, or email to say you owe back taxes, that a refund is waiting, or that there is a problem with your account.',
      'What the IRS will and will not do',
      'The IRS first contacts people by mail. It will not call to demand immediate payment, and it will not ask you to pay with gift cards.',
    ].join('\n'));
  });

  it('does not mistake a wrapped line full of names for a heading', () => {
    // Real text from the Money Smart guide: these lines used to stay broken because they look title-cased.
    const page = [
      '¡ If you think the party who called you is not really with the IRS, then call',
      'and report the incident by telephone, without delay, to the Treasury',
      'Inspector General for Tax Administration at 1-800-366-4484.',
      'If you get an email from someone claiming to be from the IRS, do not open',
      'any attachments or click on any links contained',
      'in the message. Instead, report it to the Treasury Inspector',
      'General for Tax Administration at treasury.gov/tigta and',
      'forward the e-mail to phishing@irs.gov.',
    ].join('\n');
    assert.equal(textsOf(preprocessDocuments(pdf([page])))[0], [
      '- If you think the party who called you is not really with the IRS, then call and report the incident by telephone, without delay, to the Treasury Inspector General for Tax Administration at 1-800-366-4484.',
      'If you get an email from someone claiming to be from the IRS, do not open any attachments or click on any links contained in the message. Instead, report it to the Treasury Inspector General for Tax Administration at treasury.gov/tigta and forward the e-mail to phishing@irs.gov.',
    ].join('\n'));
  });

  it('joins narrow sidebar text that was broken every few words', () => {
    const result = preprocessDocuments(pdf(['There are ways\nto customize\na power of\nattorney.']));
    assert.equal(textsOf(result)[0], 'There are ways to customize a power of attorney.');
  });
});

describe('web page cleaning', () => {
  it('drops a jump-link menu that repeats the headings, keeping the headings themselves', () => {
    const page = ['Four Signs That It’s a Scam', 'How To Avoid a Scam', BODY, 'Four Signs That It’s a Scam', BODY, 'How To Avoid a Scam', 'Hang up.'].join('\n\n');
    const result = preprocessDocuments(webPage(page));
    assert.equal(result.report.duplicateLines, 2);
    assert.equal(textsOf(result)[0], [BODY, 'Four Signs That It’s a Scam', BODY, 'How To Avoid a Scam', 'Hang up.'].join('\n\n'));
  });

  it('cuts a "Related Articles" ending, but not a similar heading near the top', () => {
    const page = ['Read more', ...Array(6).fill(BODY), 'Related Articles', 'The 6 Scams Every Veteran Should Know About', '8 Tips to Help You Spot Imposter Scams'].join('\n\n');
    const result = preprocessDocuments(webPage(page));
    assert.equal(result.report.trailingSection.heading, 'Related Articles');
    assert.ok(result.report.trailingSection.chars > 50);
    assert.ok(textsOf(result)[0].startsWith('Read more'));
    assert.ok(!textsOf(result)[0].includes('Veteran'));
  });

  it('refuses a bot-check page instead of storing it as an article', () => {
    const blocked = webPage('Checking your browser before accessing pmc.ncbi.nlm.nih.gov. This process is automatic.');
    assert.throws(() => preprocessDocuments(blocked), (error) => error instanceof UnreadableSourceError && /save it as a PDF/.test(error.message));
  });

  it('does not mistake a long article that mentions captchas for a bot check', () => {
    const article = webPage(`Some scam sites show a fake captcha. ${BODY.repeat(20)}`);
    assert.doesNotThrow(() => preprocessDocuments(article));
  });

  it('keeps a web page\'s paragraphs as they are (they are not hard-wrapped)', () => {
    const page = 'A short line without a full stop\n\nanother paragraph here';
    assert.equal(textsOf(preprocessDocuments(webPage(page)))[0], page);
  });
});

describe('Markdown and plain text', () => {
  it('keeps Markdown headings, lists, quotes and code blocks, and joins wrapped paragraphs', () => {
    const md = [
      '# The grandparent scam',
      'A caller says they are a grandchild who is',
      'in trouble and needs money.',
      '',
      '## Warning signs',
      '- You are told to keep it secret',
      '- You must pay right away',
      '> A voice that sounds right is not proof',
      '```',
      'call back on a number you know',
      'never use the number they give',
      '```',
    ].join('\n');
    assert.equal(textsOf(preprocessDocuments(textFile(md, 'grandparent.md')))[0], [
      '# The grandparent scam',
      'A caller says they are a grandchild who is in trouble and needs money.',
      '',
      '## Warning signs',
      '- You are told to keep it secret',
      '- You must pay right away',
      '> A voice that sounds right is not proof',
      '```',
      'call back on a number you know',
      'never use the number they give',
      '```',
    ].join('\n'));
  });

  it('joins hard-wrapped lines in a text file', () => {
    const result = preprocessDocuments(textFile('Hang up if a caller asks you to pay\nwith gift cards.'));
    assert.equal(textsOf(result)[0], 'Hang up if a caller asks you to pay with gift cards.');
  });
});

describe('every source', () => {
  it('normalizes ligatures and invisible characters, and counts them', () => {
    const result = preprocessDocuments(textFile('Your ﬁnancial adviser called.​ Ver­ify it.'));
    assert.equal(textsOf(result)[0], 'Your financial adviser called. Verify it.');
    assert.equal(result.report.specialCharacters, 4);
  });

  it('never touches what scams look like: links, phone numbers, amounts, emails, codes', () => {
    const signals = 'Call 1-800-555-0199 or visit https://bit.ly/pay-now?id=12 and send $500.00 in Apple gift card XQ4-77Z to refunds@irs-help.co today.';
    for (const docs of [textFile(signals), pdf([signals]), webPage(signals)]) {
      assert.equal(textsOf(preprocessDocuments(docs))[0], signals);
    }
  });

  it('is safe to run twice: the second pass changes nothing', () => {
    const pages = [1, 2, 3, 4].map((n) => `Guide header ${n}\n¡ First point that wraps onto\nthe next line\nContents ....... ${n}\n${BODY}`);
    const once = preprocessDocuments(pdf(pages));
    const twice = preprocessDocuments(once.documents);
    assert.deepEqual(textsOf(twice), textsOf(once));
    for (const rule of ['repeatedHeaders', 'pageNumbers', 'contentsLines', 'bullets', 'linesJoined', 'specialCharacters']) {
      assert.equal(twice.report[rule], 0, rule);
    }
  });

  it('reports characters before and after, and drops documents left empty', () => {
    const result = preprocessDocuments(pdf(['Contents ...... 1\nFraud ...... 2\nScams ...... 3', BODY]));
    assert.equal(result.documents.length, 1);
    assert.ok(result.report.charsBefore > result.report.charsAfter);
    assert.equal(result.report.charsAfter, BODY.length);
  });

  it('has nothing to do for an empty source', () => {
    assert.deepEqual(preprocessDocuments([]).documents, []);
  });
});

describe('selectPassages', () => {
  const p = (content) => ({ content });
  const long = (n) => `Passage ${n}: ${BODY}`;

  it('drops duplicates (ignoring case and spacing) and passages too short to mean anything', () => {
    const report = emptyReport();
    const kept = selectPassages([p(long(1)), p(`  ${long(1).toUpperCase()} `), p('Money Smart Guide10'), p(long(2))], report);
    assert.deepEqual(kept.map((x) => x.content), [long(1), long(2)]);
    assert.equal(report.passagesDuplicate, 1);
    assert.equal(report.passagesTooShort, 1);
  });

  it('keeps the first passage when every one is short, so a short file can still be added', () => {
    const report = emptyReport();
    assert.deepEqual(selectPassages([p('Hang up.'), p('Call back.')], report).map((x) => x.content), ['Hang up.']);
    assert.equal(report.passagesTooShort, 1);
  });

  it('needs enough words, not just characters', () => {
    const report = emptyReport();
    const numbers = '1234567890 '.repeat(Math.ceil(MIN_PASSAGE_CHARS / 11)).trim();
    assert.deepEqual(selectPassages([p(numbers), p(long(1))], report).map((x) => x.content), [long(1)]);
  });
});

describe('chunk boundaries', () => {
  it('never starts a passage halfway through a word', () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`);
    const text = words.join(' ');
    const known = new Set(words);
    const pieces = chunk(text);
    assert.ok(pieces.length > 1);
    for (const piece of pieces) assert.ok(known.has(piece.split(' ')[0]), `starts mid-word: "${piece.slice(0, 20)}"`);
  });

  it('starts the overlap at a sentence when there is one', () => {
    const text = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} explains one more warning sign.`).join(' ');
    for (const piece of chunk(text).slice(1)) assert.match(piece, /^Sentence number \d+/);
  });
});

describe('prepare', () => {
  const ingestorFor = (docs) => ({ sourceKey: docs[0].metadata.sourceKey, load: async () => docs });

  it('cleans, chunks and picks passages, without embedding or storing anything', async () => {
    const pages = [1, 2, 3, 4].map((n) => `Money Smart for Older Adults Resource Guide${n}\n${BODY}\n${BODY}`);
    const { loaded, documents, rows, report, source } = await prepare(ingestorFor(pdf(pages)));
    assert.equal(source, 'Guide');
    assert.equal(loaded[0].text.split('\n')[0], 'Money Smart for Older Adults Resource Guide1'); // as read
    assert.ok(!documents[0].text.includes('Resource Guide')); // as cleaned
    assert.ok(rows.every((row) => !row.content.includes('Resource Guide')));
    assert.ok(rows.every((row) => row.embedding === undefined && row.document_id === undefined));
    assert.equal(report.repeatedHeaders, 4);
    assert.equal(report.passagesDuplicate, 3); // the four pages are identical once the headers are gone
    assert.deepEqual(rows.map((row) => [row.metadata.page, row.metadata.chunk]), [[1, 0]]);
  });

  it('fails clearly when cleaning leaves nothing to store', async () => {
    const onlyContents = pdf(['Contents ...... 1\nFraud ...... 2\nScams ...... 3']);
    await assert.rejects(prepare(ingestorFor(onlyContents)), /No text could be extracted/);
  });
});
