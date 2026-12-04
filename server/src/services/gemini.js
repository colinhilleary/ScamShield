/** One generateContent request to Gemini, shared by the chat and the scam check. Returns the raw fetch Response. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function requestGemini(body, {
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
  timeoutMs = 30_000,
} = {}) {
  return fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
}

/** The text of the first candidate, or '' when Gemini stopped early (safety block, token limit) or sent nothing. */
export function candidateText(data) {
  const candidate = data?.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') return '';
  return (candidate.content?.parts ?? [])
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text).join('\n').trim();
}
