/**
 * Phrase rules for the scam check (End User story 13). They run on every message, so the check still works when
 * the AI is unavailable, and they set a floor the AI can't go below (see services/scanner.js).
 *
 * strong: on its own, a reason to stop (payment by gift card, secrecy, asking for a code).
 * weak:   common in scams but also in real messages (urgency, "verify your account").
 */

/** @typedef {{ id: string, strength: 'strong' | 'weak' | 'info', reason: string, quote: string, start: number, end: number }} Signal */

const RULES = [
  // --- strong ---
  {
    id: 'gift-card', strength: 'strong',
    reason: 'Asks for payment with gift cards or prepaid cards. Real companies and government agencies never do this.',
    pattern: /\b(?:gift ?cards?|(?:google play|itunes|apple|steam|ebay|amazon|target|walmart|vanilla) (?:gift )?cards?|prepaid (?:debit )?cards?)\b/i,
  },
  {
    id: 'wire-transfer', strength: 'strong',
    reason: 'Asks you to wire money. Wire transfers are almost impossible to get back.',
    pattern: /\b(?:wire (?:transfer|the money|the rest|it)|western union|moneygram)\b/i,
  },
  {
    id: 'crypto', strength: 'strong',
    reason: 'Asks for cryptocurrency (like Bitcoin). Scammers ask for it because it can’t be traced or reversed.',
    pattern: /\b(?:bitcoin(?: atm)?|crypto(?:currency)?|btc|ethereum|usdt|crypto atm)\b/i,
  },
  {
    id: 'cash-courier', strength: 'strong',
    reason: 'Wants someone to collect cash from you in person. Real officials, lawyers and banks don’t do this.',
    pattern: /\b(?:courier|pick up the (?:cash|money)|(?:send|mail) cash|cash in an? (?:envelope|box))\b/i,
  },
  {
    id: 'secrecy', strength: 'strong',
    reason: 'Asks you to keep it secret. Scammers do this so no one can warn you.',
    pattern: /\b(?:do ?n[o’']t|do not|don[’']t) tell (?:anyone|anybody|your (?:bank|family|kids|children)|mom|dad|the bank)|\bkeep (?:this|it) (?:a secret|between us|quiet|to yourself)\b/i,
  },
  {
    id: 'code-request', strength: 'strong',
    reason: 'Asks you to share a one-time or verification code. Anyone with that code can get into your account.',
    pattern: /\b(?:reply with|send (?:me|us)|give (?:me|us)|read (?:me|us)|tell (?:me|us)|provide|share with (?:me|us)|confirm) (?:the |your |that )?(?:\d-digit )?(?:verification |security |one[- ]time |login |pass)?(?:code|pin)\b/i,
  },
  {
    id: 'ssn', strength: 'strong',
    reason: 'Brings up your Social Security or Medicare number. Agencies don’t ask for these by text, email or surprise call.',
    pattern: /\b(?:social security number|ssn|medicare number)\b/i,
  },
  {
    id: 'prize', strength: 'strong',
    reason: 'Says you won a prize or lottery. Real prizes never ask you to pay a fee first.',
    pattern: /\b(?:you(?:[’']ve| have)? (?:won|been selected)|claim your (?:prize|reward|winnings)|lottery|sweepstakes)\b/i,
  },
  {
    id: 'arrest-threat', strength: 'strong',
    reason: 'Threatens arrest, a warrant or legal action. Real agencies don’t threaten people to make them pay.',
    pattern: /\b(?:warrant|arrest(?:ed)?|legal action|police will|in jail|bail|lawsuit (?:will|has been))\b/i,
  },
  {
    id: 'remote-access', strength: 'strong',
    reason: 'Wants to connect to your computer. Letting a stranger in gives them your files and bank accounts.',
    pattern: /\b(?:anydesk|teamviewer|remote access|ultraviewer|logmein|connect (?:to|with) your computer)\b/i,
  },
  {
    id: 'overpayment', strength: 'strong',
    reason: 'Sends you money and asks you to send part of it back. The first payment will bounce, and you lose what you sent.',
    pattern: /\b(?:send|wire|transfer|return) (?:back )?the (?:rest|difference|extra|remaining)\b/i,
  },
  {
    id: 'investment', strength: 'strong',
    reason: 'Promises an investment that doubles or can’t lose. No real investment can promise that.',
    pattern: /\b(?:double (?:it|your money)|guaranteed (?:return|profit)s?|risk[- ]free (?:investment|profit))\b/i,
  },

  // --- weak ---
  {
    id: 'urgency', strength: 'weak',
    reason: 'Rushes you to act now. Scammers use deadlines so you don’t stop to check.',
    pattern: /\b(?:urgent(?:ly)?(?! care)|act now|immediately|right away|right now|final notice|last chance|within (?:\d+|twenty[- ]four|one|two) (?:minutes?|hours?)|in \d+ minutes|today or)\b/i,
  },
  {
    id: 'account-threat', strength: 'weak',
    reason: 'Says an account or service is locked, limited, suspended or about to be cut off.',
    pattern: /\b(?:(?:account|card|service|access)(?: has been| is| was| will be)? (?:locked|limited|suspended|disabled|closed|frozen|blocked)|suspension|disconnected|shut[- ]off|unusual (?:activity|sign[- ]in)|suspicious activity)\b/i,
  },
  {
    id: 'verify-details', strength: 'weak',
    reason: 'Asks you to “verify” or “confirm” your details, a common way to steal them.',
    pattern: /\b(?:verify|confirm|update|validate) (?:your )?(?:account|identity|information|details|address|billing|payment)\b/i,
  },
  {
    id: 'password-request', strength: 'weak',
    reason: 'Asks for your password. No real company needs you to send it.',
    pattern: /\b(?:enter|confirm|send|share|provide|verify|give us) (?:your |the )?password\b/i,
  },
  {
    id: 'generic-greeting', strength: 'weak',
    reason: 'Uses a general greeting like “Dear customer” instead of your name.',
    pattern: /\bdear (?:customer|user|member|client|account holder|sir\/madam)\b/i,
  },
  {
    id: 'unpaid-toll-or-delivery', strength: 'weak',
    reason: 'Says a toll is unpaid or a package couldn’t be delivered. These are among the most common scam texts.',
    pattern: /\b(?:unpaid toll|toll (?:balance|charge|payment)|(?:could not|couldn[’']t|unable to) be delivered|redeliver(?:y)?|incomplete address)\b/i,
  },
  {
    id: 'computer-warning', strength: 'weak',
    reason: 'Claims your computer is infected. Real virus warnings don’t ask you to call a number.',
    pattern: /\b(?:computer|device|pc) (?:has been|is) (?:infected|hacked|compromised)|\bvirus(?:es)? (?:detected|found)\b/i,
  },
  {
    id: 'fee-to-receive', strength: 'weak',
    reason: 'Asks for a fee before you can receive money. That fee is the scam.',
    pattern: /\b(?:processing|release|transfer|clearance|handling) fee\b/i,
  },
];

/** Every rule the message breaks, once each, with the first place it matched. */
export function findRuleSignals(text) {
  /** @type {Signal[]} */
  const signals = [];
  for (const { id, strength, reason, pattern } of RULES) {
    const match = pattern.exec(text);
    if (match) signals.push({ id, strength, reason, quote: match[0], start: match.index, end: match.index + match[0].length });
  }
  return signals.sort((a, b) => a.start - b.start);
}
