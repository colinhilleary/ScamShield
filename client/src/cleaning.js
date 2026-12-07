// Developer story 7: turning the server's cleaning report (server/src/ingestion/preprocess.js) into words.
import { listOf, plural } from './format.js';

// Report counts of things that were taken out, and what one of them is called.
const REMOVED = [
  ['repeatedHeaders', 'repeated header'],
  ['pageNumbers', 'page number'],
  ['contentsLines', 'table-of-contents line'],
  ['duplicateLines', 'repeated menu line'],
];
// Other report counts: [key, verb, what one is called, words after the count].
const CHANGED = [
  ['linesJoined', 'rejoined', 'broken line'],
  ['bullets', 'tidied', 'bullet'],
  ['specialCharacters', 'fixed', 'special character'],
  ['passagesTooShort', 'dropped', 'passage', ' too short to be useful'],
  ['passagesDuplicate', 'dropped', 'duplicate passage'],
];

/** One sentence saying what cleaning changed, e.g. "Cleaning removed 104 repeated headers and rejoined 1,419 broken lines." */
export function cleaningSummary(report) {
  if (!report) return '';
  const removed = REMOVED.filter(([key]) => report[key]).map(([key, word]) => plural(report[key], word));
  if (report.trailingSection) removed.push(`the "${report.trailingSection.heading}" section`);

  const actions = removed.length ? [`removed ${listOf(removed)}`] : [];
  for (const [key, verb, word, after = ''] of CHANGED) {
    if (report[key]) actions.push(`${verb} ${plural(report[key], word)}${after}`);
  }
  return actions.length ? `Cleaning ${listOf(actions)}.` : 'Cleaning found nothing that needed fixing.';
}

/** The rows of the preview's "what cleaning did" table: what the rule does, and how to read its number. */
export const CLEANING_RULES = [
  { key: 'repeatedHeaders', label: 'Repeated headers and footers removed', example: true },
  { key: 'pageNumbers', label: 'Page numbers removed', example: true },
  { key: 'contentsLines', label: 'Table-of-contents lines removed', example: true },
  { key: 'duplicateLines', label: 'Repeated menu lines removed (web pages)', example: true },
  { key: 'linesJoined', label: 'Lines broken mid-sentence rejoined' },
  { key: 'bullets', label: 'Bullet symbols tidied into list items' },
  { key: 'specialCharacters', label: 'Special or invisible characters fixed' },
  { key: 'passagesTooShort', label: 'Passages dropped as too short to be useful' },
  { key: 'passagesDuplicate', label: 'Passages dropped as duplicates' },
];
