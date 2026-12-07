import { createApp } from '../src/app.js';
import { createScanner } from '../src/services/scanner.js';
import { openDb } from '../src/db.js';
import { createUser } from '../src/users.js';

export const PASSWORD = 'pass-12345-x';

/** A fake fetch that answers every Gemini request with this HTTP status and body (an object is sent as JSON). */
export const geminiReply = (status, body) => async () =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A fake fetch where Gemini answers with this text (finishReason STOP unless another is given). */
export const geminiAnswer = (text, finishReason = 'STOP') =>
  geminiReply(200, { candidates: [{ finishReason, content: { parts: [{ text }] } }] });

/** Start the app on a random port with a fresh in-memory database. */
export async function startTestServer(options = {}) {
  const db = openDb(':memory:');
  // Stub the chat reply so tests never call the real Gemini API.
  const chatReply = async (message) => `Test reply to: ${message}`;
  // ...and never search the real knowledge base, even if SUPABASE_URL is set.
  const chatRetrieve = async () => ({ passages: [], status: 'not_configured' });
  const performanceStore = { record: async () => {} };
  const app = createApp({
    db, authLimit: { windowMs: 60_000, max: 1000 }, chatReply, chatRetrieve,
    // The scam check uses its rules only, with no Gemini call and no search.
    scanAnalyze: createScanner({ judge: null, retrieve: chatRetrieve }),
    performanceStore,
    ...options,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    base,
    client: () => makeClient(base),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** A fetch wrapper that remembers the session cookie, like a browser tab. */
export function makeClient(base) {
  let cookie = '';

  async function request(method, path, body, headers = {}) {
    // FormData sets its own multipart Content-Type (with the boundary), so don't override it.
    const isForm = body instanceof FormData;
    const res = await fetch(base + path, {
      method,
      headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined || isForm || typeof body === 'string' ? body : JSON.stringify(body),
    });
    for (const setCookie of res.headers.getSetCookie()) {
      const [pair] = setCookie.split(';');
      cookie = pair.endsWith('=') ? '' : pair;
    }
    const text = await res.text();
    // Responses are JSON, except file downloads, which come back as plain text here, and streams of one JSON
    // object per line (ndjson), which come back as an array.
    const type = res.headers.get('content-type') ?? '';
    const parse = type.includes('ndjson') ? (body) => body.trim().split('\n').map((line) => JSON.parse(line))
      : type.includes('json') ? JSON.parse : (body) => body;
    return { status: res.status, headers: res.headers, body: text ? parse(text) : null };
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body, headers) => request('POST', path, body ?? {}, headers),
    raw: request,
    async loginAs(db, role, username = role) {
      await createUser(db, { username, password: PASSWORD, role });
      const res = await request('POST', '/api/auth/login', { username, password: PASSWORD });
      if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
    },
  };
}
