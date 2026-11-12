// The shared Supabase client (supabase/client.js): configuration checks, the request timeout, and the
// plain-language errors. Nothing here reaches the network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  assertConfigured,
  check,
  getClient,
  isConfigured,
  readSettings,
  REQUEST_TIMEOUT_MS,
  SupabaseError,
  validateSettings,
} from '../src/supabase/client.js';

const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const jwtWithRole = (role) => `header.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;

describe('settings', () => {
  it('reads the secret key, falling back to the legacy service-role variable', () => {
    assert.deepEqual(readSettings({ SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'b' }), { url: URL_OK, key: 'a' });
    assert.deepEqual(readSettings({ SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: 'b' }), { url: URL_OK, key: 'b' });
  });

  it('is configured only when both the URL and a key are set', () => {
    assert.equal(isConfigured({ SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: 'k' }), true);
    assert.equal(isConfigured({ SUPABASE_URL: URL_OK }), false);
    assert.equal(isConfigured({ SUPABASE_SECRET_KEY: 'k' }), false);
    assert.equal(isConfigured({}), false);
  });

  it('says what to set when it is not configured (HTTP 503)', () => {
    assert.throws(() => assertConfigured({}), (error) => {
      assert.ok(error instanceof SupabaseError);
      assert.equal(error.status, 503);
      assert.match(error.message, /SUPABASE_URL and SUPABASE_SECRET_KEY/);
      return true;
    });
    assert.doesNotThrow(() => assertConfigured({ SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: 'k' }));
  });
});

describe('validateSettings', () => {
  it('accepts an https project URL with a secret key or a service_role key', () => {
    assert.equal(validateSettings({ url: URL_OK, key: 'sb_secret_abc' }).origin, URL_OK);
    assert.equal(validateSettings({ url: `${URL_OK}/`, key: jwtWithRole('service_role') }).origin, URL_OK);
  });

  it('rejects a URL that is not a bare https project URL', () => {
    for (const url of ['http://abc.supabase.co', `${URL_OK}/rest/v1`, 'https://user:pass@abc.supabase.co', `${URL_OK}/?x=1`, `${URL_OK}/#top`, 'not a url']) {
      assert.throws(() => validateSettings({ url, key: 'sb_secret_abc' }), /SUPABASE_URL/, url);
    }
  });

  it('rejects anon and publishable keys, which would fail on every call', () => {
    for (const key of ['sb_publishable_abc', jwtWithRole('anon'), jwtWithRole('authenticated'), 'not-a-key', 'a.b.c']) {
      assert.throws(() => validateSettings({ url: URL_OK, key }), /not an anon\/publishable key/, key);
    }
  });
});

describe('getClient', () => {
  const env = { SUPABASE_URL: URL_OK, SUPABASE_SECRET_KEY: 'sb_secret_one' };

  it('refuses to build a client when Supabase is not configured', () => {
    assert.throws(() => getClient({}, () => assert.fail('should not build')), SupabaseError);
  });

  it('builds one client with a server-friendly configuration, and reuses it', () => {
    const built = [];
    const makeClient = (url, key, options) => {
      const client = { url, key, options };
      built.push(client);
      return client;
    };
    const first = getClient(env, makeClient);
    assert.equal(getClient(env, makeClient), first);
    assert.equal(built.length, 1);
    assert.equal(first.url, URL_OK);
    assert.equal(first.key, 'sb_secret_one');
    assert.deepEqual(first.options.auth, { persistSession: false, autoRefreshToken: false });
    assert.equal(typeof first.options.global.fetch, 'function');

    const second = getClient({ ...env, SUPABASE_SECRET_KEY: 'sb_secret_two' }, makeClient); // the key changed
    assert.notEqual(second, first);
    assert.equal(built.length, 2);
  });

  it('gives every request a time limit, and still honours the caller\'s own abort', async (t) => {
    let seen;
    t.mock.method(globalThis, 'fetch', async (_input, init) => {
      seen = init;
      return new Response('ok');
    });
    const client = getClient({ ...env, SUPABASE_SECRET_KEY: 'sb_secret_timeout' }, (url, key, options) => options);
    assert.ok(REQUEST_TIMEOUT_MS > 0);

    await client.global.fetch('https://example.com/a', { method: 'GET' });
    assert.ok(seen.signal instanceof AbortSignal);
    assert.equal(seen.signal.aborted, false);

    const controller = new AbortController();
    await client.global.fetch('https://example.com/b', { signal: controller.signal });
    controller.abort();
    assert.equal(seen.signal.aborted, true);
  });
});

describe('check', () => {
  const failsWith = (error, expectedStatus, pattern) =>
    assert.throws(() => check({ data: null, error }, 'do the thing'), (thrown) => {
      assert.ok(thrown instanceof SupabaseError);
      assert.equal(thrown.status, expectedStatus);
      assert.match(thrown.message, pattern);
      assert.equal(thrown.cause, error);
      return true;
    });

  it('returns the data when there is no error', () => {
    assert.deepEqual(check({ data: [1, 2], error: null }, 'x'), [1, 2]);
    assert.equal(check({ data: null, error: null }, 'x'), null);
  });

  it('turns the database functions\' conflict and not-found codes into 409 and 404', () => {
    failsWith({ code: 'PT409', message: 'Document changed' }, 409, /changed/);
    failsWith({ code: 'PT404', message: 'Document not found' }, 404, /not found/);
  });

  it('points at the migrations when a table, function or bucket is missing', () => {
    for (const error of [
      { code: 'PGRST205', message: 'Could not find the table' },
      { code: '42P01', message: 'relation does not exist' },
      { code: '42703', message: 'column does not exist' },
      { code: 'PGRST202', message: 'Could not find the function' },
      { status: 404, message: 'Bucket not found' },
    ]) {
      failsWith(error, 503, /server\/supabase\/migrations/);
    }
  });

  it('says the credentials were rejected', () => {
    failsWith({ status: 401, message: 'Unauthorized' }, 503, /SUPABASE_SECRET_KEY/);
    failsWith({ statusCode: '403', message: 'Forbidden' }, 503, /SUPABASE_SECRET_KEY/);
    failsWith({ code: '', message: 'Invalid API key' }, 503, /SUPABASE_SECRET_KEY/);
  });

  it('says Supabase could not be reached for network failures and timeouts', () => {
    failsWith({ message: 'TypeError: fetch failed' }, 503, /could not be reached/);
    failsWith({ message: 'The operation was aborted due to timeout' }, 503, /could not be reached/);
  });

  it('describes anything else with the action and Supabase\'s message (HTTP 502)', () => {
    failsWith({ code: '23514', message: 'new row violates check constraint' }, 502, /couldn't do the thing: new row violates check constraint\./);
  });
});
