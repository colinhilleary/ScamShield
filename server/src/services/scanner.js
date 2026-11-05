/**
 * Scam text analysis.
 *
 * `analyzeText` is the seam for the real detector (retrieval over known scam
 * patterns plus an LLM judgment). The keyword check below is only a placeholder
 * so the results page can be built and tested end to end.
 */
const PLACEHOLDER_RED_FLAGS = {
  'gift card': 'Asks for payment by gift card. Legitimate organizations never do this.',
  'wire transfer': 'Asks for a wire transfer, which is very hard to reverse.',
  urgent: 'Uses urgency to rush you into acting.',
  'act now': 'Uses urgency to rush you into acting.',
  'verify your account': 'Asks you to "verify" account details, a common phishing tactic.',
  'social security': 'Mentions your Social Security number.',
  password: 'Asks for or mentions a password.',
  'you have won': 'Claims you won a prize you never entered for.',
  suspended: 'Threatens that an account will be suspended or closed.',
  'do not tell': 'Asks you to keep this secret from family or your bank.',
};

export async function analyzeText(text) {
  const lowered = text.toLowerCase();
  const reasons = [];
  for (const [phrase, reason] of Object.entries(PLACEHOLDER_RED_FLAGS)) {
    if (lowered.includes(phrase) && !reasons.includes(reason)) reasons.push(reason);
  }

  let level;
  let label;
  if (reasons.length >= 3) {
    level = 'high';
    label = 'Very likely a scam';
  } else if (reasons.length > 0) {
    level = 'medium';
    label = 'Possibly a scam. Be careful';
  } else {
    level = 'low';
    label = 'No obvious warning signs found';
  }
  return { level, label, reasons };
}
