/* /api/caller/* — the caller dashboard API. All logic lives in lib/caller/api.js
   (auth, rate limits, CSRF and every route); this file only adds the error boundary. */
import { json } from "../../../lib/http.js";
import { handleCallerApi } from "../../../lib/caller/api.js";

export async function onRequest({ request, env }) {
  try {
    return await handleCallerApi(request, env);
  } catch (err) {
    console.error("Unhandled caller API error", err?.message || err);
    return json({ ok: false, error: "Something went wrong. Please try again." }, 500, { "X-Robots-Tag": "noindex, nofollow" });
  }
}
