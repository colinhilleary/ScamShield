// The one place that talks to Supabase. Everything else (the dataset catalog in services/dataset.js and the
// chunk store in ingestion/knowledgeStore.js) builds on this: a single client, a request timeout, a check
// that the key is a server key, and plain-language errors.
//
// Needs two environment variables (put them in the repo-root .env for local development):
//   SUPABASE_URL         https://<project-ref>.supabase.co
//   SUPABASE_SECRET_KEY  the project's secret key (or legacy service_role key). Server only: it bypasses
//                        row level security, so never send it to the browser.
import { createClient } from "@supabase/supabase-js";

/** Longest we wait for any one Supabase request, so a stalled connection can't hang a request forever. */
export const REQUEST_TIMEOUT_MS = 60_000;

/** Supabase isn't configured, isn't reachable, or rejected a request. `status` is the HTTP status to answer with. */
export class SupabaseError extends Error {
  constructor(message, { status = 503, cause } = {}) {
    super(message, { cause });
    this.status = status;
  }
}

const SETUP_HINT = " Run the SQL files in server/supabase/migrations on your Supabase project first (see the README).";

export function readSettings(env = process.env) {
  return { url: env.SUPABASE_URL, key: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY };
}

export function isConfigured(env = process.env) {
  const { url, key } = readSettings(env);
  return Boolean(url && key);
}

/** Throws a SupabaseError (HTTP 503) if the two environment variables aren't set. */
export function assertConfigured(env = process.env) {
  if (!isConfigured(env)) {
    throw new SupabaseError("Supabase isn't configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY (see the README).");
  }
}

/** Reject a malformed project URL, and an anon/publishable key (which would silently fail on every call). */
export function validateSettings({ url, key }) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
      throw new Error();
    }
    origin = parsed.origin;
  } catch {
    throw new SupabaseError("Set SUPABASE_URL to your HTTPS project URL, like https://abcdefghijklmnop.supabase.co.");
  }

  if (!key.startsWith("sb_secret_")) {
    let role;
    try {
      role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role;
    } catch {
      // Not a JWT either: rejected below.
    }
    if (role !== "service_role") {
      throw new SupabaseError("Use a Supabase server secret or service_role key for SUPABASE_SECRET_KEY, not an anon/publishable key.");
    }
  }
  return { origin, key };
}

function fetchWithTimeout(input, init = {}) {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return fetch(input, { ...init, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

let cached; // { id, client }: rebuilt if the environment variables change

/** The shared Supabase client. Throws a SupabaseError if Supabase isn't configured or the key is the wrong kind. */
export function getClient(env = process.env, makeClient = createClient) {
  assertConfigured(env);
  const { url, key } = readSettings(env);
  const id = `${url}|${key}`;
  if (cached?.id !== id) {
    const { origin } = validateSettings({ url, key });
    cached = {
      id,
      client: makeClient(origin, key, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: fetchWithTimeout },
      }),
    };
  }
  return cached.client;
}

const MISSING_SETUP_CODES = ["PGRST202", "PGRST205", "42P01", "42703", "42883"];

/**
 * supabase-js returns { data, error } instead of throwing. Turn an error into a SupabaseError whose
 * message says what to do about it, and return the data otherwise.
 * @param {{ data: any, error: any }} result
 * @param {string} action  what we were doing, e.g. "save the chunks"
 */
export function check({ data, error }, action) {
  if (!error) return data;
  const code = String(error.code ?? "");
  const status = Number(error.status ?? error.statusCode) || undefined;
  const message = String(error.message ?? "");
  const cause = error;

  if (code === "PT409") throw new SupabaseError("This document changed. Reload it before saving again.", { status: 409, cause });
  if (code === "PT404") throw new SupabaseError("Document not found.", { status: 404, cause });
  if (MISSING_SETUP_CODES.includes(code) || /bucket not found/i.test(message)) {
    throw new SupabaseError(`Supabase isn't set up for this feature yet.${SETUP_HINT}`, { cause });
  }
  if (status === 401 || status === 403 || /invalid api key|invalid jwt/i.test(message)) {
    throw new SupabaseError("Supabase rejected the backend credentials. Check SUPABASE_SECRET_KEY.", { cause });
  }
  if (/fetch failed|timeout|aborted|network/i.test(message)) {
    throw new SupabaseError("Supabase could not be reached. Please try again.", { cause });
  }
  throw new SupabaseError(`Supabase couldn't ${action}: ${message}.`, { status: 502, cause });
}
