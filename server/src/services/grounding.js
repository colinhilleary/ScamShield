/**
 * Grounding (End User story: "responses are grounded in the provided dataset"). The chat answers
 * scam questions only from retrieved knowledge-base passages. This module holds the pieces that enforce
 * it: spotting small talk (classifyQuestion in prompts/intents.js), the fixed replies used when the
 * dataset has no answer, and checking the citations in a generated answer (answerQuestion in services/chat.js).
 */

// What the model is told to reply, exactly, when the passages don't answer the question.
export const NOT_IN_DATASET = 'NOT_IN_DATASET';

// Fixed replies, written by the team rather than generated, so no answer is ever made up.
export const NOT_FOUND_REPLY = "I couldn't find information about that in ScamShield's reference material, "
  + "so I won't guess. Try asking in a different way, or ask about a specific kind of scam. If you're "
  + "worried a scam is happening right now, don't send money or share any codes, and talk to someone you trust.";
export const UNAVAILABLE_REPLY = "I can't reach ScamShield's reference material right now, so I can't give "
  + "you a reliable answer. Please try again in a few minutes. If you're worried a scam is happening right "
  + "now, don't send money or share any codes, and talk to someone you trust.";

/** The fixed reply for a question the dataset couldn't answer, by the retriever's status. */
export function fallbackReply(retrievalStatus) {
  return retrievalStatus === 'connected' ? NOT_FOUND_REPLY : UNAVAILABLE_REPLY;
}

const SMALL_TALK = new RegExp(
  '^(?:(?:hi|hello|hey|howdy|greetings|good (?:morning|afternoon|evening|day)'
  + '|thanks?(?: you)?(?: (?:so|very) much| a lot)?(?: for (?:your|the|all your) help| for that)?|thx|ty|ok(?:ay)?|cool|great|got it'
  + '|bye|goodbye|see you|how are you|who are you|what can you do)(?: there| again| scamshield)? ?)+$',
);

/**
 * True for a message that is only a greeting, thanks or similar. Those get a short conversational
 * reply with no scam facts in it. Anything else is a question that must be answered from the dataset.
 */
export function isSmallTalk(message) {
  const words = message.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words !== '' && SMALL_TALK.test(words);
}

/**
 * Check the [n] citations in a generated answer against the sources that were actually supplied.
 * Citations to numbers that don't exist are removed from the text (the model must not point a reader
 * at a source that isn't there). Returns the cleaned text and the source numbers it still cites, in order.
 */
export function checkCitations(text, sourceCount) {
  const cited = [];
  const cleaned = text.replace(/\s?\[(\d+(?:\s*,\s*\d+)*)\]/g, (match, list) => {
    const valid = list.split(',').map((n) => Number(n.trim())).filter((n) => n >= 1 && n <= sourceCount);
    if (!valid.length) return '';
    for (const n of valid) if (!cited.includes(n)) cited.push(n);
    return `${match.startsWith(' ') ? ' ' : ''}[${valid.join(', ')}]`;
  });
  return { text: cleaned.trim(), cited };
}
