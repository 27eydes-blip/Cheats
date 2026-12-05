/* Talks only to this site's /api/command. Writes carry the CSRF token from /me. */
let csrf = null;
export const setCsrf = (t) => {
  csrf = t;
};

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || `Request failed (${status}).`);
    this.status = status;
    this.data = data || {};
  }
}

async function call(method, path, body) {
  const init = { method, headers: { Accept: "application/json" }, credentials: "same-origin" };
  if (method !== "GET") {
    init.headers["Content-Type"] = "application/json";
    if (csrf) init.headers["X-CSRF-Token"] = csrf;
    init.body = JSON.stringify(body || {});
  }
  let res;
  try {
    res = await fetch(`/api/command/${path}`, init);
  } catch {
    throw new ApiError(0, { error: "Can't reach the server. Check your connection." });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) throw new ApiError(res.status, data);
  return data;
}

export const get = (path) => call("GET", path);
export const post = (path, body) => call("POST", path, body);
