"""Scam text analysis.

`analyze_text` is the seam for the real detector (retrieval over known scam
patterns plus an LLM judgment). The keyword check below is only a placeholder
so the results page can be built and tested end to end.
"""

PLACEHOLDER_RED_FLAGS = {
    'gift card': 'Asks for payment by gift card. Legitimate organizations never do this.',
    'wire transfer': 'Asks for a wire transfer, which is very hard to reverse.',
    'urgent': 'Uses urgency to rush you into acting.',
    'act now': 'Uses urgency to rush you into acting.',
    'verify your account': 'Asks you to "verify" account details, a common phishing tactic.',
    'social security': 'Mentions your Social Security number.',
    'password': 'Asks for or mentions a password.',
    'you have won': 'Claims you won a prize you never entered for.',
    'suspended': 'Threatens that an account will be suspended or closed.',
    'do not tell': 'Asks you to keep this secret from family or your bank.',
}


def analyze_text(text: str) -> dict:
    lowered = text.lower()
    reasons = []
    for phrase, reason in PLACEHOLDER_RED_FLAGS.items():
        if phrase in lowered and reason not in reasons:
            reasons.append(reason)

    if len(reasons) >= 3:
        level, label = 'high', 'Very likely a scam'
    elif reasons:
        level, label = 'medium', 'Possibly a scam. Be careful'
    else:
        level, label = 'low', 'No obvious warning signs found'

    return {'level': level, 'label': label, 'reasons': reasons}
