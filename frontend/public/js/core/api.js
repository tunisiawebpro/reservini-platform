// API client for the restaurant platform.
// All requests include credentials so the HttpOnly session cookie is sent.
// The frontend and API share the same origin, so no CORS headers are needed.

const API = "/api/v1";

async function request(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
    ...options,
  });

  // Login and session checks may legitimately return 401; their callers decide what to do.
  if (res.status === 401 && !["/auth/login", "/auth/me"].includes(path)) {
    // Session expired or missing. Redirect to login.
    window.location.href = "/login.html";
    throw new Error("unauthenticated");
  }

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const err = new Error(
      data?.error?.message || `Request failed (${res.status})`,
    );
    err.status = res.status;
    err.code = data?.error?.code;
    err.details = data?.error?.details;
    throw err;
  }

  return data;
}

export const api = {
  get: (path) => request(path, { method: "GET" }),
  post: (path, body) =>
    request(path, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),
  patch: (path, body) =>
    request(path, { method: "PATCH", body: JSON.stringify(body) }),
  // Raw binary upload (images): the Content-Type comes from the blob itself.
  upload: (path, blob) =>
    request(path, {
      method: "POST",
      headers: { "content-type": blob.type },
      body: blob,
    }),
  del: (path) => request(path, { method: "DELETE" }),
};
