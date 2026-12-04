export const INTENTS = {
  scam_check: {
    label: 'Scam check',
    description: 'Asks whether a specific message, call, email or offer is a scam, or pastes one in.',
    instructions: `The user wants to know whether a specific message, call, email or offer is a scam.
Start with a one-line verdict: "Likely a scam", "Possibly a scam" or "Probably safe, but be careful".
Then list the warning signs you see in it, then what to do next.
Never tell them to click a link, call a number or reply to anything in the message itself.`,
    temperature: 0.2,
    maxOutputTokens: 1024,
    useRetrieval: true,
  },
  recovery: {
    label: 'Recovery help',
    description: 'Says they have already paid, shared details or clicked something, and asks what to do.',
    instructions: `The user may already have lost money or shared personal information. Be calm and reassuring:
being scammed is not their fault. Give short numbered steps, most urgent first: contact their bank or card
company, change passwords, and report it at reportfraud.ftc.gov. Keep it short so it is easy to act on.`,
    temperature: 0.2,
    maxOutputTokens: 1024,
    useRetrieval: true,
  },
  factual: {
    label: 'Factual lookup',
    description: 'Asks for a specific fact: what something is, where to report, who to call.',
    instructions: `Answer the specific question directly in a few sentences, without extra background.
Prefer facts from the retrieved passages and cite them.`,
    temperature: 0.1,
    maxOutputTokens: 512,
    useRetrieval: true,
  },
  explanation: {
    label: 'Explanation',
    description: 'Asks how or why something works, such as how a type of scam operates.',
    instructions: `Explain how it works, step by step, in plain language.
Include one short everyday example, then end with how to protect yourself.`,
    temperature: 0.4,
    maxOutputTokens: 1536,
    useRetrieval: true,
  },
  creative: {
    label: 'Creative',
    description: 'Asks for a practice script, story, role-play or other creative material.',
    instructions: `The user wants creative material for scam awareness, such as a practice script, a short story
or a role-play. Make it clearly fictional and keep the focus on how to recognize and refuse the scam.
Never write material that could itself be used to scam someone, such as a convincing fake message.`,
    temperature: 0.9,
    maxOutputTokens: 1536,
    useRetrieval: false,
  },
  general: {
    label: 'General',
    description: 'Greetings and anything that does not fit another type.',
    instructions: '',
    temperature: 0.5,
    maxOutputTokens: 1024,
    useRetrieval: true,
  },
};

export const PASTED_MESSAGE_LENGTH = 280;

const RULES = [
  { intent: 'recovery', pattern: /\b(i('ve| have)? (already )?(sent|paid|gave|given|clicked|shared|wired|transferred)|(been|got|was|were) scammed|scammed me|lost (my )?money|what (do|should|can) i do now)\b/i },
  { intent: 'creative', typedOnly: true, pattern: /\b(write|create|make up|role-?play|act out|pretend|story|script|poem|song)\b/i },
  { intent: 'scam_check', pattern: /\b(is (this|that|it) (a )?(scam|real|legit|fake|safe)|scam or not|legit|real or fake|(got|received|getting) (a|an|this) (text|call|email|letter|message|voicemail))\b/i },
  { intent: 'explanation', typedOnly: true, pattern: /\b(how (do|does|did|can|could) (a |an |the |these |those |they |scammers? )?[a-z]+|why (do|does|is|are|would)|explain|what happens)\b/i },
  { intent: 'factual', typedOnly: true, pattern: /\b(what (is|are) (a |an |the )?|where (do|can|should) i|who (do|should|can) i|when (do|should|can|is)|how (many|much|long)|phone number|website for)/i },
];

export function classifyQuestion(message) {
  const pasted = message.length > PASTED_MESSAGE_LENGTH;
  for (const rule of RULES) {
    if (pasted && rule.typedOnly) continue;
    const match = message.match(rule.pattern);
    if (match) return { intent: rule.intent, reason: `matched "${match[0].trim()}"` };
  }
  if (pasted) return { intent: 'scam_check', reason: 'long message, probably pasted in to check' };
  return { intent: 'general', reason: 'no rule matched' };
}

export function buildPrompt(intent, baseInstruction) {
  const template = INTENTS[intent] ?? INTENTS.general;
  return {
    intent: INTENTS[intent] ? intent : 'general',
    label: template.label,
    systemInstruction: template.instructions
      ? `${baseInstruction}\n\nQuestion type: ${template.label}.\n${template.instructions}`
      : baseInstruction,
    generationConfig: { temperature: template.temperature, maxOutputTokens: template.maxOutputTokens },
    useRetrieval: template.useRetrieval,
  };
}