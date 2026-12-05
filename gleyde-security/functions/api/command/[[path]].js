/* /api/command/* — the Command Center API. All logic lives in lib/command/api.js
   (auth, rate limits, CSRF, roles and every route); this file only adds the error boundary. */
import { json } from "../../../lib/http.js";
import { handleCommandApi } from "../../../lib/command/api.js";

export async function onRequest({ request, env }) {
  try {
    return await handleCommandApi(request, env);
  } catch (err) {
    console.error("Unhandled Command Center API error", err?.message || err);
    return json({ ok: false, error: "Something went wrong. Please try again." }, 500, { "X-Robots-Tag": "noindex, nofollow" });
  }
}
