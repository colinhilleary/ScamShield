import { DatasetError } from '../errors.js';

/** Backend-only HTTP client; no database or storage secret is sent to React. */
export function createSupabaseClient({ url, key, fetchImpl = fetch }) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('Set SUPABASE_URL to your HTTPS project URL.'); }
  const headers = { apikey: key };
  if (!key?.startsWith('sb_secret_')) {
    let role;
    try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role; } catch { /* Invalid below. */ }
    if (role !== 'service_role') throw new Error('Use a Supabase server secret or service_role key, not an anon/publishable key.');
    headers.Authorization = `Bearer ${key}`;
  }

  return async function request(endpoint, { method = 'GET', body, pdf = false, download = false, allowMissing = false } = {}) {
    let response;
    try {
      response = await fetchImpl(`${origin}/${endpoint}`, {
        method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': pdf ? 'application/pdf' : 'application/json' }) },
        ...(body === undefined ? {} : { body: pdf ? body : JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch { throw new DatasetError(503, 'Supabase could not be reached. Please try again.'); }
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      // Storage uses HTTP 400 + NoSuchBucket when a bucket has not been created.
      if (allowMissing && error?.code === 'NoSuchBucket') return null;
      if (error?.code === 'PT409') throw new DatasetError(409, 'This document changed. Reload it before saving again.');
      if (error?.code === 'PT404') throw new DatasetError(404, 'Document not found.');
      if (response.status === 401 || response.status === 403) throw new DatasetError(503, 'Supabase rejected the backend credentials.');
      if (response.status === 404 || ['PGRST202', 'PGRST205', '42P01'].includes(error?.code)) {
        throw new DatasetError(503, 'Dataset setup is incomplete. Run supabase/dataset.sql in the Supabase SQL Editor.');
      }
      throw new DatasetError(502, 'The Supabase operation failed. Refresh the document before trying again.');
    }
    if (download) return Buffer.from(await response.arrayBuffer());
    if (response.status === 204) return null;
    return response.json();
  };
}
