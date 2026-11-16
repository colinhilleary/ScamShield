// Developer story 7: turning the server's cleaning report (server/src/ingestion/preprocess.js) into words.

const count = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function list(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** One sentence saying what cleaning changed, e.g. "Cleaning removed 104 repeated headers and rejoined 1,419 broken lines." */
export function cleaningSummary(report) {
  if (!report) return '';
  const removed = [];
  if (report.repeatedHeaders) removed.push(count(report.repeatedHeaders, 'repeated header'));
  if (report.pageNumbers) removed.push(count(report.pageNumbers, 'page number'));
  if (report.contentsLines) removed.push(count(report.contentsLines, 'table-of-contents line'));
  if (report.duplicateLines) removed.push(count(report.duplicateLines, 'repeated menu line'));
  if (report.trailingSection) removed.push(`the "${report.trailingSection.heading}" section`);

  const actions = [];
  if (removed.length) actions.push(`removed ${list(removed)}`);
  if (report.linesJoined) actions.push(`rejoined ${count(report.linesJoined, 'broken line')}`);
  if (report.bullets) actions.push(`tidied ${count(report.bullets, 'bullet')}`);
  if (report.specialCharacters) actions.push(`fixed ${count(report.specialCharacters, 'special character')}`);
  if (report.passagesTooShort) actions.push(`dropped ${count(report.passagesTooShort, 'passage')} too short to be useful`);
  if (report.passagesDuplicate) actions.push(`dropped ${count(report.passagesDuplicate, 'duplicate passage')}`);
  return actions.length ? `Cleaning ${list(actions)}.` : 'Cleaning found nothing that needed fixing.';
}

/** The rows of the preview's "what cleaning did" table: what the rule does, and how to read its number. */
export const CLEANING_RULES = [
  { key: 'repeatedHeaders', label: 'Repeated headers and footers removed', example: 'repeatedHeaders' },
  { key: 'pageNumbers', label: 'Page numbers removed', example: 'pageNumbers' },
  { key: 'contentsLines', label: 'Table-of-contents lines removed', example: 'contentsLines' },
  { key: 'duplicateLines', label: 'Repeated menu lines removed (web pages)', example: 'duplicateLines' },
  { key: 'linesJoined', label: 'Lines broken mid-sentence rejoined' },
  { key: 'bullets', label: 'Bullet symbols tidied into list items' },
  { key: 'specialCharacters', label: 'Special or invisible characters fixed' },
  { key: 'passagesTooShort', label: 'Passages dropped as too short to be useful' },
  { key: 'passagesDuplicate', label: 'Passages dropped as duplicates' },
];
