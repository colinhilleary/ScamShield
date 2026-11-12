// Parsing a scraped web page (ingestion method 2), from saved HTML so no network is needed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { WebPageIngestor } from '../src/ingestion/WebPageIngestor.js';

describe('WebPageIngestor.parse', () => {
  const body = 'Scammers pretend to be from an organization you know. '.repeat(20);

  it('uses the main article, not teaser <article>s that come before it', () => {
    const html = `<html><head><title>How To Avoid a Scam</title></head><body>
      <nav>Home | Scams</nav>
      <article class="teaser"><h2>Related: Gift card scams</h2></article>
      <article class="teaser"><p>Related: Imposter scams</p></article>
      <main><article><h1>How To Avoid a Scam</h1><p>${body}</p><ul><li>Never pay with gift cards.</li></ul></article></main>
      <footer>Contact us</footer>
    </body></html>`;
    const [doc] = new WebPageIngestor('https://example.com/avoid?utm_source=x').parse(html);

    assert.equal(doc.source, 'How To Avoid a Scam');
    assert.match(doc.text, /Scammers pretend/);
    assert.match(doc.text, /Never pay with gift cards/);
    assert.doesNotMatch(doc.text, /Related:|Home \| Scams|Contact us/);
    assert.equal(doc.metadata.url, 'https://example.com/avoid'); // tracking query stripped
  });

  it('falls back to the page body when there is no article or main', () => {
    const [doc] = new WebPageIngestor('https://example.com/').parse(`<body><div><p>${body}</p></div></body>`);
    assert.match(doc.text, /Scammers pretend/);
  });

  it('returns nothing for a page without text', () => {
    assert.deepEqual(new WebPageIngestor('https://example.com/').parse('<body><script>x()</script></body>'), []);
  });
});
