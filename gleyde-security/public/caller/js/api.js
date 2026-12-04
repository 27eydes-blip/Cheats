/* Talks to /api/caller/*. Reads are plain GETs; every write carries the CSRF token
   the server handed us in /me, as JSON, same-origin only. */

let csrf = "";
export const setCsrf = (t) => {
  csrf = t || "";
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || "Something went wrong. Please try again.");
    this.status = status;
    this.body = body || {};
  }
}

async function call(method, path, body) {
  const init = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (method !== "GET") {
    init.headers["Content-Type"] = "application/json";
    init.headers["X-CSRF-Token"] = csrf;
    init.body = JSON.stringify(body || {});
  }
  let res;
  try {
    res = await fetch(`/api/caller/${path}`, init);
  } catch {
    throw new ApiError(0, { error: "You seem to be offline. Check your connection and try again." });
  }
  if (res.ok && (res.headers.get("Content-Type") || "").startsWith("text/csv")) return res;
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  get: (path) => call("GET", path),
  post: (path, body) => call("POST", path, body),
  del: (path) => call("DELETE", path),
};
