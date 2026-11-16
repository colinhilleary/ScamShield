// Developer story 7: clean and preprocess text before it is chunked and embedded, so the passages the
// chatbot searches are real content. Each rule below fixes something found in the team's real sources:
//
//   PDFs (e.g. Money Smart):  a running header on 104 of 105 pages, a table-of-contents page full of
//                             "..... 21" lines, bullets that come out as "¡", and 58% of lines broken
//                             mid-sentence (hard wraps), which made passages start and end mid-thought
//   Web pages:                a jump-link menu that repeats the headings, "Related Articles" lists at
//                             the end, and bot-check pages ("Checking your browser") instead of articles
//
// Every rule counts what it changed, for the cleaning report developers see after adding a document.
// URLs, phone numbers, email addresses and amounts are never touched: they are what scams look like.
import path from "node:path";

import { RawDocument } from "./Ingestor.js";

/** The source can't be used as it is (e.g. a website answered with a bot check instead of the article). */
export class UnreadableSourceError extends Error {}

// Passages shorter than this carry too little meaning to be worth searching (when the source has others).
export const MIN_PASSAGE_CHARS = 60;
export const MIN_PASSAGE_WORDS = 8;

const HIDDEN_CHARACTERS = /[­​-‍⁠﻿]/g; // soft hyphen, zero-width spaces, BOM
const SPECIAL_CHARACTERS = /[ﬀ-ﬆ ]/g; // ligatures (ﬁ ﬂ ...) and non-breaking spaces
// A bullet symbol at the start of a line, followed by a space. "¡" is how one PDF font encodes its bullets.
const BULLET = /^[ \t]*[•▪◦●○■□➢►✓‣⁃∙·¡](?=\s)/;
const LIST_ITEM = /^(?:[-*+]\s|\d{1,3}[.)]\s|[a-z][.)]\s)/;
const ENDS_SENTENCE = /[.!?:;]["'”’)\]]*$/;
const JOINING_WORD = /\b(?:and|or|but|the|a|an|of|to|for|with|in|on|at|by|from|that|your|is|are|was|be)$/i;
const CONTENTS_LINE = /(?:\.\s?){4,}\s*\d{1,4}\s*$/; // "Investment Fraud ............ 21"
const CONTENTS_HEADING = /^(?:table of )?contents$/i;
const PAGE_NUMBER = /^(?:(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?|[-–—]\s*\d{1,4}\s*[-–—])$/i;
const TRAILING_SECTION = new RegExp(
  "^(?:related (?:articles|stories|posts|resources|content|reading|links)|you (?:may|might) also (?:like|enjoy)" +
    "|more (?:from|on) |recommended(?: for you| reading)?$|read (?:more|next)$|share this|popular (?:articles|stories)" +
    "|latest (?:articles|news)$|sign up for|subscribe to)",
  "i",
);
const BOT_CHECK = /checking your browser|just a moment\.\.\.|enable javascript and cookies|verify (?:that )?you are (?:a )?human|are you a robot|captcha|access denied|attention required|request (?:was )?blocked/i;

/** 'pdf', 'markdown', 'text' or 'web', from what the ingestor recorded about a document. */
export function kindOf(doc) {
  if (doc.metadata?.sourceType === "web_scrape") return "web";
  const ext = path.extname(doc.metadata?.fileName ?? "").toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (ext === ".md") return "markdown";
  return "text";
}

/** An empty report: every number a developer might want to see about what cleaning did. */
export function emptyReport() {
  return {
    charsBefore: 0,
    charsAfter: 0,
    specialCharacters: 0, // ligatures, non-breaking and invisible characters normalized
    bullets: 0, // bullet symbols turned into "- " list items
    repeatedHeaders: 0, // running headers/footers removed (lines repeated at the top or bottom of most pages)
    pageNumbers: 0,
    contentsLines: 0, // table-of-contents lines removed
    duplicateLines: 0, // short lines repeated on a web page (menus, jump links)
    trailingSection: null, // { heading, chars } of a "Related articles"-style ending that was cut
    linesJoined: 0, // lines broken mid-sentence put back together
    passagesTooShort: 0, // set by selectPassages
    passagesDuplicate: 0, // set by selectPassages
    examples: { repeatedHeaders: [], pageNumbers: [], contentsLines: [], duplicateLines: [] },
  };
}

function noteExample(report, rule, line) {
  const list = report.examples[rule];
  if (list.length < 3 && !list.includes(line)) list.push(line);
}

function normalizeCharacters(text, report) {
  report.specialCharacters += (text.match(SPECIAL_CHARACTERS) ?? []).length + (text.match(HIDDEN_CHARACTERS) ?? []).length;
  // NFKC turns ligatures into plain letters and non-breaking spaces into spaces.
  return text.replace(/\r\n?/g, "\n").normalize("NFKC").replace(HIDDEN_CHARACTERS, "");
}

function normalizeBullets(lines, report) {
  return lines.map((line) => {
    if (!BULLET.test(line)) return line;
    report.bullets += 1;
    return line.replace(BULLET, "-").replace(/^-\s+/, "- ");
  });
}

const signature = (line) => line.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
const EDGE_LINES = 3; // headers and footers live in the first and last few lines of a page
const HEADER_MAX_CHARS = 120; // and they are short: a long line that repeats is content, not a header

/** Positions of the first and last few non-empty lines of a page. */
function edgePositions(lines) {
  const filled = lines.map((line, i) => (line.trim() ? i : -1)).filter((i) => i >= 0);
  return new Set([...filled.slice(0, EDGE_LINES), ...filled.slice(-EDGE_LINES)]);
}

/**
 * PDFs: remove running headers and footers (a line that appears at the top or bottom of at least half
 * the pages, ignoring page numbers inside it), and lines that are only a page number.
 */
function removeHeadersAndPageNumbers(pages, report) {
  const counts = new Map();
  for (const lines of pages) {
    const short = [...edgePositions(lines)].filter((i) => lines[i].trim().length <= HEADER_MAX_CHARS);
    const seenHere = new Set(short.map((i) => signature(lines[i])));
    for (const sig of seenHere) counts.set(sig, (counts.get(sig) ?? 0) + 1);
  }
  const threshold = Math.max(3, Math.ceil(pages.length / 2));
  const repeated = new Set([...counts].filter(([sig, n]) => n >= threshold && sig.length > 2).map(([sig]) => sig));

  return pages.map((lines) => {
    const edges = edgePositions(lines);
    return lines.filter((line, i) => {
      if (!edges.has(i)) return true;
      const text = line.trim();
      if (repeated.has(signature(line))) {
        report.repeatedHeaders += 1;
        noteExample(report, "repeatedHeaders", text);
        return false;
      }
      if (PAGE_NUMBER.test(text)) {
        report.pageNumbers += 1;
        noteExample(report, "pageNumbers", text);
        return false;
      }
      return true;
    });
  });
}

/** Remove table-of-contents lines, and the "Contents" heading of a page that had several of them. */
function removeContents(lines, report) {
  const kept = lines.filter((line) => {
    if (!CONTENTS_LINE.test(line.trim())) return true;
    report.contentsLines += 1;
    noteExample(report, "contentsLines", line.trim());
    return false;
  });
  const removedHere = lines.length - kept.length;
  if (removedHere < 3) return kept;
  return kept.filter((line) => {
    if (!CONTENTS_HEADING.test(line.trim())) return true;
    report.contentsLines += 1;
    return false;
  });
}

/** Web pages: drop earlier copies of short lines that appear more than once (menus, jump links to headings). */
function removeDuplicateLines(lines, report) {
  const lastIndex = new Map();
  lines.forEach((line, i) => {
    const key = line.trim().toLowerCase();
    if (key && key.length <= 80) lastIndex.set(key, i);
  });
  return lines.filter((line, i) => {
    const key = line.trim().toLowerCase();
    if (!key || key.length > 80 || lastIndex.get(key) === i) return true;
    report.duplicateLines += 1;
    noteExample(report, "duplicateLines", line.trim());
    return false;
  });
}

/** Web pages: cut a "Related articles" / "You may also like" ending, if it is in the second half of the page. */
function cutTrailingSection(lines, report) {
  const total = lines.reduce((sum, line) => sum + line.length + 1, 0);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    if (offset >= total / 2 && TRAILING_SECTION.test(lines[i].trim())) {
      const removed = lines.slice(i);
      report.trailingSection = { heading: lines[i].trim(), chars: removed.reduce((sum, line) => sum + line.length + 1, 0) };
      return lines.slice(0, i);
    }
    offset += lines[i].length + 1;
  }
  return lines;
}

/** A short line most of whose words are capitalized, with no sentence ending: a heading, not a broken sentence. */
function isHeading(line, kind) {
  const text = line.trim();
  if (kind === "markdown" && /^#{1,6}\s/.test(text)) return true;
  if (!text || text.length > 80 || ENDS_SENTENCE.test(text) || LIST_ITEM.test(text)) return false;
  // A wrapped line of a paragraph full of names ("in the message. Instead, report it to the Treasury Inspector")
  // can look title-cased; headings don't start in lowercase or stop on a joining word.
  if (/^[a-z]/.test(text) || JOINING_WORD.test(text)) return false;
  const words = text.split(/\s+/).filter((word) => /[A-Za-z]{4,}/.test(word));
  if (!words.length) return false;
  return words.filter((word) => /^[^a-z]*[A-Z]/.test(word)).length / words.length >= 0.6;
}

function startsBlock(line, kind) {
  const text = line.trim();
  if (LIST_ITEM.test(text) || isHeading(text, kind)) return true;
  return kind === "markdown" && /^(?:#|>|```|\|)/.test(text);
}

/**
 * Put back together lines that a PDF or a hard-wrapped text file broke mid-sentence, so passages start
 * and end at real sentence and paragraph boundaries. Blank lines, headings, list items and lines that
 * end a sentence keep their breaks.
 */
function reflow(lines, kind, report) {
  const out = [];
  const shortLine = shortLineLength(lines);
  let inCodeBlock = false; // Markdown ``` blocks keep their lines exactly
  let lastLine = ""; // the last input line, before joining: its length says whether wrapping cut it off
  for (const line of lines) {
    const previousLine = lastLine;
    lastLine = line.trim();
    if (kind === "markdown" && /^```/.test(line.trim())) {
      inCodeBlock = !inCodeBlock;
      out.push(line);
      continue;
    }
    if (inCodeBlock) {
      out.push(line);
      continue;
    }
    const prev = out[out.length - 1];
    const lowercaseStart = /^[a-z]/.test(line.trim());
    // A line that stops well short of the wrap width is a heading ("Tax and government impersonation scams")
    // or the end of a paragraph, not a sentence broken by wrapping; only a lowercase line can continue it.
    const endedShort = shortLine > 0 && previousLine.length < shortLine && !/[,-]$/.test(previousLine);
    // After a list item, a capitalised line continues it only when wrapping visibly cut the item off
    // ("…report the incident to the Treasury" / "Inspector General…"); otherwise it's a new paragraph.
    const listEnded = LIST_ITEM.test(prev?.trim() ?? "") && shortLine === 0;
    const joinable = line.trim() && prev?.trim() && !ENDS_SENTENCE.test(prev.trim()) && !isHeading(prev, kind)
      && !startsBlock(line, kind) && !(kind === "markdown" && /^(?:```|\|)/.test(prev.trim()))
      && (lowercaseStart || (!endedShort && !listEnded));
    if (!joinable) {
      out.push(line);
      continue;
    }
    report.linesJoined += 1;
    // A word hyphenated across the break ("scam-" + "mers") is re-joined without the hyphen.
    out[out.length - 1] = /[A-Za-z]-$/.test(prev) && /^[a-z]/.test(line.trim())
      ? prev.slice(0, -1) + line.trim()
      : `${prev.trimEnd()} ${line.trim()}`;
  }
  return out;
}

/**
 * How long a line has to be to look like it was cut off by wrapping: 60% of the document's wrap width,
 * taken as the length most of its longer lines reach (90th percentile). 0 (no line counts as short) when
 * there are too few lines to tell.
 */
function shortLineLength(lines) {
  const lengths = lines.map((line) => line.trim().length).filter(Boolean).sort((a, b) => a - b);
  if (lengths.length < 5) return 0;
  return lengths[Math.floor(lengths.length * 0.9)] * 0.6;
}

const tidy = (lines) => lines.map((line) => line.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Clean the documents of one source (all the pages of a PDF, or the one document of a page or text file).
 * Throws an UnreadableSourceError if a web page is a bot check instead of an article.
 *
 * @param {RawDocument[]} documents
 * @returns {{ documents: RawDocument[], report: ReturnType<typeof emptyReport> }}
 *   documents with no text left after cleaning are dropped
 */
export function preprocessDocuments(documents) {
  const report = emptyReport();
  report.charsBefore = documents.reduce((sum, doc) => sum + doc.text.length, 0);
  if (!documents.length) return { documents, report };
  const kind = kindOf(documents[0]);

  if (kind === "web") {
    const text = documents.map((doc) => doc.text).join("\n");
    if (text.length < 2000 && BOT_CHECK.test(text)) {
      throw new UnreadableSourceError(
        "That website showed a bot check instead of the article, so there is nothing useful to store. "
          + "Open the page in your browser, save it as a PDF, and upload the PDF instead.",
      );
    }
  }

  let pages = documents.map((doc) => normalizeBullets(normalizeCharacters(doc.text, report).split("\n"), report));
  if (kind === "pdf") pages = removeHeadersAndPageNumbers(pages, report);
  pages = pages.map((lines) => removeContents(lines, report));
  if (kind === "web") pages = pages.map((lines) => cutTrailingSection(removeDuplicateLines(lines, report), report));
  else pages = pages.map((lines) => reflow(lines, kind, report));

  const cleaned = documents
    .map((doc, i) => new RawDocument(tidy(pages[i]), doc.source, doc.metadata))
    .filter((doc) => doc.text);
  report.charsAfter = cleaned.reduce((sum, doc) => sum + doc.text.length, 0);
  return { documents: cleaned, report };
}

const wordCount = (text) => text.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length;

/**
 * Choose which chunks become passages: drop exact duplicates (ignoring case and spacing) and chunks too
 * short to mean anything on their own. A source never loses all its passages: if every chunk is short,
 * the first one is kept.
 *
 * @template {{ content: string }} T
 * @param {T[]} chunks
 * @param {ReturnType<typeof emptyReport>} report  updated with what was dropped
 * @returns {T[]}
 */
export function selectPassages(chunks, report) {
  const seen = new Set();
  const unique = chunks.filter((piece) => {
    const key = piece.content.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(key)) {
      report.passagesDuplicate += 1;
      return false;
    }
    seen.add(key);
    return true;
  });
  const meaningful = unique.filter((piece) => piece.content.length >= MIN_PASSAGE_CHARS && wordCount(piece.content) >= MIN_PASSAGE_WORDS);
  if (!meaningful.length) {
    report.passagesTooShort += Math.max(0, unique.length - 1);
    return unique.slice(0, 1);
  }
  report.passagesTooShort += unique.length - meaningful.length;
  return meaningful;
}
