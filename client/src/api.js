// Small fetch wrapper for the Express API. Errors carry the server's message and any field errors.
async function request(method, url, body) {
  const fileUpload = body instanceof Blob;
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': fileUpload ? 'application/pdf' : 'application/json',
      ...(fileUpload && body.name ? { 'X-File-Name': encodeURIComponent(body.name) } : {}) },
    body: method === 'GET' ? undefined : fileUpload ? body : JSON.stringify(body ?? {}),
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
};

/** A friendly message for network failures as well as API errors. */
export function errorMessage(error) {
  return error instanceof TypeError ? 'Sorry, I could not reach the server. Please try again.' : error.message;
}
