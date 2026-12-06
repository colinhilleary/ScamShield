// Shared wording and number/date formatting for the client.

/** "1 passage", "1,434 passages". */
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** "a", "a and b", "a, b and c". */
export function listOf(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A timestamp (ISO string or milliseconds) in the reader's own locale and time zone, e.g. "Dec 3, 2026, 6:18 PM". */
export const formatDate = (value) => (value ? dateTime.format(new Date(value)) : '');

const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** A duration in milliseconds as seconds, e.g. "4.5 seconds". */
export function formatSeconds(ms) {
  const seconds = oneDecimal.format(ms / 1000);
  return `${seconds} ${seconds === '1' ? 'second' : 'seconds'}`;
}
