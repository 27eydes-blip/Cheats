/* Response helpers and small database helpers shared by every caller API module. */
import { json } from "../http.js";
import { CONVERSATION_OUTCOMES } from "./validate.js";

export const NOINDEX = { "X-Robots-Tag": "noindex, nofollow" };
export const CONV_SQL = CONVERSATION_OUTCOMES.map((o) => `'${o}'`).join(","); // constants, not input

export const ok = (body, status = 200, extra = {}) => json({ ok: true, ...body }, status, { ...NOINDEX, ...extra });
export const fail = (status, error, extra = {}) => json({ ok: false, error, ...extra }, status, NOINDEX);
export const tooMany = (sec) => json({ ok: false, error: "Too many requests. Please wait a moment and try again." }, 429, { ...NOINDEX, "Retry-After": String(sec) });

export async function audit(db, user, action, target = null, detail = null) {
  await db.prepare("INSERT INTO audit_log (at, actor_email, action, target, detail) VALUES (?, ?, ?, ?, ?)")
    .bind(Date.now(), user.email, action, target, detail).run();
}

/* A positive number setting, else `fallback`. */
export async function setting(db, key, fallback) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/* A whole-number setting where 0 is meaningful (e.g. commission off). */
export async function settingInt(db, key, fallback = 0) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  const n = Number(row?.value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

/* The goal limits an admin set, and this caller's goal kept inside them. */
export async function goalFor(db, callerRow) {
  const team = await setting(db, "daily_goal", 10);
  const min = await setting(db, "goal_min", 3);
  const max = Math.max(min, await setting(db, "goal_max", 50));
  const own = Number(callerRow?.daily_goal);
  const goal = Number.isInteger(own) && own > 0 ? Math.min(max, Math.max(min, own)) : team;
  return { goal, team, min, max, personal: Number.isInteger(own) && own > 0 };
}

/* The first name teammates see: the caller's chosen display name, else their first name,
   always cut to the first word so only a first name is ever shared. */
export function shownName(row) {
  const name = String(row?.display_name || row?.first_name || "").trim();
  return name.split(/\s+/)[0] || "Caller";
}

export function initials(row) {
  const parts = String(row?.display_name || row?.first_name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
