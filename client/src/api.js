// Small fetch wrapper for the Express API. Errors carry the server's message and any field errors.
async function request(method, url, body) {
  // Three kinds of body:
  //  - FormData (multipart file upload) sets its own Content-Type. The server only accepts multipart
  //    with the X-Requested-With header, which cross-site forms can't send (see server/src/app.js).
  //  - Blob (raw PDF) is sent as-is to the authenticated document-file endpoint.
  //  - anything else is JSON.
  const isForm = body instanceof FormData;
  const isPdf = body instanceof Blob;
  let headers;
  if (isForm) headers = { 'X-Requested-With': 'ScamShield' };
  else if (isPdf) {
    headers = {
      'Content-Type': 'application/pdf',
      ...(body.name ? { 'X-File-Name': encodeURIComponent(body.name) } : {}),
    };
  } else headers = { 'Content-Type': 'application/json' };

  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers,
    body: method === 'GET' ? undefined : isForm || isPdf ? body : JSON.stringify(body ?? {}),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    // Empty or non-JSON body.
  }

  if (!res.ok) {
    const error = new Error(data?.error || 'Something went wrong. Please try again.');
    error.status = res.status;
    error.fieldErrors = data?.errors ?? null;
    throw error;
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  patch: (url, body) => request('PATCH', url, body),
  /** POST a FormData (multipart) body, e.g. a file upload. */
  upload: (url, formData) => request('POST', url, formData),
};

/** A friendly message for network failures as well as API errors. */
export function errorMessage(error) {
  return error instanceof TypeError ? 'Sorry, I could not reach the server. Please try again.' : error.message;
}
