// Small fetch wrapper for the Express API. Errors carry the server's message and any field errors.
async function request(method, url, body) {
  // Two kinds of body:
  //  - FormData (a file upload) sets its own multipart Content-Type. The server only accepts multipart
  //    with the X-Requested-With header, which cross-site forms can't send (see server/src/app.js).
  //  - anything else is JSON (even "nothing", as {}, because the server only accepts JSON writes).
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: isForm ? { 'X-Requested-With': 'ScamShield' } : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : isForm ? body : JSON.stringify(body ?? {}),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    // Empty or non-JSON body.
  }

  if (!res.ok) throw responseError(res, data);
  return data;
}

/** The error for a failed response `res` whose JSON body is `data`: the server's message, status and any field errors. */
export function responseError(res, data) {
  const error = new Error(data?.error || 'Something went wrong. Please try again.');
  error.status = res.status;
  error.fieldErrors = data?.errors ?? null;
  return error;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  patch: (url, body) => request('PATCH', url, body),
  delete: (url) => request('DELETE', url),
  /** POST a FormData (multipart) body, e.g. a file upload. */
  upload: (url, formData) => request('POST', url, formData),
};

/** A friendly message for network failures as well as API errors. */
export function errorMessage(error) {
  return error instanceof TypeError ? 'Sorry, I could not reach the server. Please try again.' : error.message;
}
