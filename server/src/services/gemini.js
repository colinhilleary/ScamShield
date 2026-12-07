/**
 * Every Gemini call goes through here: the chat, the scam check, and later the adaptive quiz, where Gemini writes
 * new questions as JSON in a fixed shape (generateJson with a responseSchema). This file owns the request, the key
 * check, the timeout and reading the answer. When something goes wrong it throws a GeminiError whose `reason` names
 * what happened, so each feature can explain it in its own words (or quietly fall back) without parsing responses.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/**
 * Why a Gemini call failed:
 * - not_configured: no API key is set
 * - bad_key: Google rejected the key
 * - no_model: the configured model doesn't exist
 * - busy: rate limited or out of quota (429)
 * - service_error: any other error status
 * - incomplete: Gemini stopped early (safety block, token limit) or sent no text
 * - bad_json: generateJson got text that isn't JSON
 * - timeout: no answer in time
 * - failed: anything else (no connection, a reply that isn't Gemini's)
 */
export class GeminiError extends Error {
  constructor(reason, { status } = {}) {
    super(`Gemini request failed: ${reason}${status ? ` (${status})` : ''}`);
    this.name = 'GeminiError';
    this.reason = reason;
    this.status = status;
  }
}

/** The text of the first candidate, or '' when Gemini stopped early or sent nothing. Thought parts are skipped. */
function candidateText(data) {
  const candidate = data?.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') return '';
  return (candidate.content?.parts ?? [])
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text).join('\n').trim();
}

/** Turn an error status into a reason. Only Google's known error codes are read; its message is never passed on. */
async function errorReason(response) {
  if (response.status === 429) return 'busy';
  const body = await response.json().catch(() => null);
  const invalidKey = body?.error?.details?.some((detail) => detail.reason === 'API_KEY_INVALID');
  if (invalidKey || response.status === 401 || response.status === 403) return 'bad_key';
  if (response.status === 404) return 'no_model';
  return 'service_error';
}

/**
 * Send one generateContent request (`request` is its JSON body) and return the answer's text.
 * Options: apiKey, model, fetchImpl (for tests), timeoutMs, and signal to cancel it. Throws GeminiError.
 */
export async function generateText(request, {
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
  timeoutMs = 30_000,
  signal,
} = {}) {
  if (!apiKey?.trim()) throw new GeminiError('not_configured');

  let data;
  try {
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        body: JSON.stringify(request),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) throw new GeminiError(await errorReason(response), { status: response.status });
    data = await response.json();
  } catch (error) {
    if (error instanceof GeminiError) throw error;
    throw new GeminiError(error.name === 'TimeoutError' || error.name === 'AbortError' ? 'timeout' : 'failed');
  }

  const text = candidateText(data);
  if (!text) throw new GeminiError('incomplete');
  return text;
}

/**
 * Like generateText, but Gemini must answer with JSON matching `schema` (Gemini's responseSchema format), which is
 * returned parsed. The caller still checks the values: the schema shapes the answer, it doesn't guarantee sense.
 */
export async function generateJson(request, { schema, ...options }) {
  const text = await generateText({
    ...request,
    generationConfig: { ...request.generationConfig, responseMimeType: 'application/json', responseSchema: schema },
  }, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('bad_json');
  }
}
