/**
 * Used by the server before the scam check and the chat call Gemini, and by the client before "Ask about this
 * message" fills in the chat box.
 *
 * Take card numbers, ID numbers and one-time codes out of a pasted message before any of it leaves the server
 * (to Gemini or the knowledge-base search). People often paste a message with these in it; the check doesn't need them.
 */

/** The Luhn checksum every payment card number passes, so a long order number isn't mistaken for a card. */
function isCardNumber(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function redactSensitive(text) {
  return text
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, (match) => (isCardNumber(match.replace(/\D/g, '')) ? '[card number removed]' : match))
    .replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, '[ID number removed]')
    .replace(/\b(code|pin|passcode|otp)\b([^\d\n]{0,20})\b\d{4,8}\b/gi, '$1$2[code removed]')
    .replace(/\b\d{8,}\b/g, '[number removed]');
}
