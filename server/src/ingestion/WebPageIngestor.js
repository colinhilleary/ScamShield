// Ingestion method 2: web scraping (e.g. the team's NCOA, FTC, PMC, AARP articles).
// cheerio: parses HTML on the server and lets you query it with jQuery-style selectors.
import * as cheerio from "cheerio";

import { Ingestor, RawDocument } from "./Ingestor.js";

// Elements that are never article content
const NOISE = [
  "script", "style", "noscript", "iframe", "svg", "form", "button",
  "nav", "header", "footer", "aside",
  "[role=navigation]", "[role=banner]", "[role=contentinfo]", "[aria-hidden=true]",
  ".advertisement", ".ad", ".ads", ".newsletter", ".social-share", ".cookie-banner",
].join(",");

// Where the main content usually lives, best guess first
const CONTENT_ROOTS = ["article", "main", "[role=main]", "#content", ".content", "body"];

// Block elements whose text we keep, so paragraphs stay separate
const BLOCKS = "h1, h2, h3, h4, p, li, blockquote, td";

/** The page couldn't be fetched as HTML (an error status, or not a web page). */
export class PageFetchError extends Error {}

export class WebPageIngestor extends Ingestor {
  sourceType = "web_scrape";

  /**
   * @param {string} url
   * @param {object} [options]
   * @param {string} [options.title]       override the page's own title
   * @param {boolean} [options.stripQuery] drop ?tracking=params (default true)
   * @param {number} [options.timeoutMs]
   */
  constructor(url, { title, stripQuery = true, timeoutMs = 20000 } = {}) {
    super();
    this.url = WebPageIngestor.normalizeUrl(url, stripQuery);
    this.title = title;
    this.timeoutMs = timeoutMs;
  }

  static normalizeUrl(rawUrl, stripQuery = true) {
    const url = new URL(rawUrl); // throws on malformed input
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Only http and https URLs can be scraped");
    }
    // Basic guard so the endpoint can't be pointed at your own machine or network.
    // Not complete protection: keep the route restricted to developers/admins.
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(url.hostname)) {
      throw new Error("Refusing to scrape a local or private address");
    }
    if (stripQuery) url.search = "";
    url.hash = "";
    return url.toString();
  }

  // Pages often have several <article>s (related-story teasers, banners) before the real one,
  // so "the first <article>" can be a 20-character teaser. For each selector, most specific
  // first, take its longest match and use it if it holds at least half of the page's text.
  static findContentRoot($) {
    const textLength = (el) => $(el).text().replace(/\s+/g, " ").trim().length;
    const pageLength = textLength($("body"));

    for (const selector of CONTENT_ROOTS) {
      let best = null;
      let bestLength = 0;
      $(selector).each((_, el) => {
        const length = textLength(el);
        if (length > bestLength) [best, bestLength] = [el, length];
      });
      if (best && bestLength >= pageLength / 2) return $(best);
    }
    return $("body");
  }

  get sourceKey() {
    return `url:${this.url}`;
  }

  async load() {
    const response = await fetch(this.url, {
      headers: {
        // Some sites reject requests with no browser-like headers
        "User-Agent": "Mozilla/5.0 (compatible; ScamShieldBot/1.0; class project)",
        Accept: "text/html",
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new PageFetchError(`Fetching ${this.url} failed with status ${response.status}`);
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) {
      throw new PageFetchError(`Expected an HTML page but got "${contentType}"`);
    }

    return this.parse(await response.text());
  }

  // Separate from load() so it can be unit-tested with saved HTML, no network needed
  parse(html) {
    const $ = cheerio.load(html);

    const title =
      this.title ||
      $('meta[property="og:title"]').attr("content")?.trim() ||
      $("title").first().text().trim() ||
      $("h1").first().text().trim() ||
      this.url;

    $(NOISE).remove();

    const root = WebPageIngestor.findContentRoot($);

    // Keep only the innermost blocks (an <li> containing a <p> would otherwise be counted twice)
    const paragraphs = root
      .find(BLOCKS)
      .filter((_, el) => $(el).find(BLOCKS).length === 0)
      .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
      .get()
      .filter((text) => text.length > 0);

    const text = paragraphs.length ? paragraphs.join("\n\n") : root.text();
    if (!text.trim()) return [];

    return [
      new RawDocument(text, title, {
        sourceType: this.sourceType,
        sourceKey: this.sourceKey,
        url: this.url,
        scrapedAt: new Date().toISOString(),
      }),
    ];
  }
}