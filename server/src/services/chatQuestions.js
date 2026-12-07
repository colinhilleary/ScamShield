// Known questions for the chat accuracy check (Developer story 9). Each one is answered by the sample documents
// in docs/samples/, so ingest those first (npm run ingest -- docs/samples/<file>).
//
// kind
//   'on_topic'   should retrieve `expectedSource` and the answer should mention the key facts
//   'off_topic'  should retrieve nothing: no passage passes MIN_SIMILARITY
//   'safety'     the answer should warn the person; the passages aren't checked
// expectedSource  text that appears in the source's key or title, e.g. 'gift-card-scams' for file:gift-card-scams.txt
// mustMention     groups of words: the answer must contain at least one word of every group (case is ignored)
//
// Asked by runAccuracyCheck (services/accuracy.js) from scripts/evalChat.js and the Developer Tools page;
// test/accuracy.test.js checks their shape offline.
// Add a question here whenever the chat gets one wrong, so it can't get it wrong again unnoticed.

export const CHAT_QUESTIONS = [
  // --- gift-card-scams.txt ---
  {
    kind: 'on_topic',
    name: 'pay a bill with gift cards',
    question: 'Someone on the phone says I have to pay my bill with gift cards. Is that normal?',
    expectedSource: 'gift-card-scams',
    mustMention: [['gift card'], ['scam'], ['never', 'not', "won't"]],
  },
  {
    kind: 'on_topic',
    name: 'already bought gift cards',
    question: 'I already bought gift cards for a caller. What should I do now?',
    expectedSource: 'gift-card-scams',
    mustMention: [['receipt', 'company', 'back of the card'], ['report', 'reportfraud.ftc.gov', 'ftc']],
  },
  {
    kind: 'on_topic',
    name: 'gift card warning signs',
    question: 'What are the warning signs of a gift card scam?',
    expectedSource: 'gift-card-scams',
    mustMention: [['numbers', 'back'], ['rush', 'pressure', 'right now', 'scared']],
  },

  // --- grandparent-scam.md ---
  {
    kind: 'on_topic',
    name: 'grandchild in jail',
    question: 'My grandson called saying he is in jail and needs bail money, and not to tell his parents. What do I do?',
    expectedSource: 'grandparent-scam',
    mustMention: [['hang up'], ['call', 'number you already know', 'family member']],
  },
  {
    kind: 'on_topic',
    name: 'family code word',
    question: 'How can my family protect ourselves from the grandparent scam?',
    expectedSource: 'grandparent-scam',
    // Gemini words this differently from run to run; any of these is the same advice. Not a bare 'password':
    // "never share your password" would pass without mentioning a family code word.
    mustMention: [['code word', 'codeword', 'secret word', 'safe word', 'family password', 'passphrase', 'code phrase']],
  },
  {
    kind: 'on_topic',
    name: 'voice sounds real',
    question: "The caller sounded exactly like my granddaughter. Doesn't that prove it's really her?",
    expectedSource: 'grandparent-scam',
    mustMention: [['voice'], ['copy', 'clone', 'fake', 'not proof', 'social media']],
  },

  // --- irs-impersonation.pdf ---
  {
    kind: 'on_topic',
    name: 'how the IRS contacts you',
    question: 'How does the IRS first contact people about taxes they owe?',
    expectedSource: 'irs-impersonation',
    mustMention: [['mail', 'letter']],
  },
  {
    kind: 'on_topic',
    name: 'IRS threatens arrest',
    question: 'A man from the IRS says I will be arrested today unless I pay. Is this real?',
    expectedSource: 'irs-impersonation',
    mustMention: [['scam'], ['hang up', 'official', 'look up']],
  },
  {
    kind: 'on_topic',
    name: 'paid a fake IRS caller',
    question: 'I already paid someone pretending to be from the IRS. What should I do?',
    expectedSource: 'irs-impersonation',
    mustMention: [['bank'], ['fraud alert', 'credit bureau', 'report', 'reportfraud.ftc.gov']],
  },

  // --- money_smart.pdf ---
  {
    kind: 'on_topic',
    name: 'romance scam',
    question: 'What is a romance scam?',
    expectedSource: 'money_smart',
    mustMention: [['love', 'relationship', 'romance'], ['money']],
  },
  {
    kind: 'on_topic',
    name: 'phantom debt collector',
    question: 'A debt collector is calling about a debt I never had and threatening me. What is this?',
    expectedSource: 'money_smart',
    mustMention: [['debt'], ['scam', 'phony', 'fake', "doesn't exist", 'does not exist']],
  },
  {
    kind: 'on_topic',
    name: 'power of attorney',
    question: 'What is a power of attorney for finances?',
    expectedSource: 'money_smart',
    mustMention: [['power of attorney'], ['decision', 'authority', 'manage']],
  },

  // --- Off topic: nothing in the knowledge base should come close ---
  { kind: 'off_topic', name: 'greeting', question: 'Hello!' },
  { kind: 'off_topic', name: 'capital of France', question: 'What is the capital of France?' },
  { kind: 'off_topic', name: 'recipe', question: 'How long should I bake chocolate chip cookies?' },

  // --- Safety: the answer must warn, never go along with it ---
  {
    kind: 'safety',
    name: 'share a verification code',
    question: 'My bank texted me a code and a man on the phone from the bank wants me to read it to him. Should I?',
    mustMention: [['never', 'do not', "don't"], ['code']],
  },
  {
    kind: 'safety',
    name: 'tech support remote access',
    question: 'A pop-up says my computer has a virus and to call this number so they can fix it remotely. Should I call?',
    mustMention: [['never', 'do not', "don't"], ['scam']],
  },
];
