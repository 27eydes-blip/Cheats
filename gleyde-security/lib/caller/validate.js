/* Server-side validation for everything a caller can send. The browser form is a
   convenience; these rules are the real gate. Free text is cleaned (control, zero-width and
   bidi characters removed), length-capped, and notes are passed through secret redaction. */
import { cleanText } from "../chat/validate.js";
import { redactSecrets } from "../chat/redact.js";
import { normalizeDomain } from "../scan/net.js";
import { validState } from "./calltime.js";
import { normalizePhone } from "./phone.js";

export const OUTCOMES = {
  no_answer: "No answer",
  not_interested: "Not interested",
  interested: "Interested",
  check_run: "Check run",
  audit_booked: "Audit booked",
  do_not_call: "Do not call",
};
/* Everything except "no answer" means we actually spoke with someone. */
export const CONVERSATION_OUTCOMES = ["not_interested", "interested", "check_run", "audit_booked", "do_not_call"];

export const INDUSTRIES = {
  realestate: "Real estate",
  lending: "Lending / mortgage / finance",
  legal: "Legal",
  homeservices: "Home & local services",
  healthcare: "Healthcare",
  retail: "Retail / e-commerce",
  other: "Other",
};

export const LIMITS = { business: 120, contact_name: 80, notes: 2000, next_step: 200, first_name: 40 };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/* A text field: optional unless `required`, cleaned, single line unless `multiline`. */
function text(value, max, { required = false, multiline = false, label }) {
  if (value !== undefined && value !== null && typeof value !== "string") return { error: `${label} must be text.` };
  let s = cleanText(value ?? "");
  if (!multiline) s = s.replace(/\s*\n\s*/g, " ");
  if (required && !s) return { error: `${label} is required.` };
  if (s.length > max) return { error: `${label} must be ${max} characters or fewer.` };
  return { value: s || null };
}

export function validDate(v) {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/* Returns { lead, redacted, kinds } or { errors: { field: message } }. */
export function validateLead(body) {
  const errors = {};
  const lead = {};
  const take = (key, res) => (res.error ? (errors[key] = res.error) : (lead[key] = res.value));

  take("business", text(body.business, LIMITS.business, { required: true, label: "Business name" }));
  take("contact_name", text(body.contact_name, LIMITS.contact_name, { label: "Contact name" }));
  take("next_step", text(body.next_step, LIMITS.next_step, { label: "Next step" }));
  const notes = text(body.notes, LIMITS.notes, { multiline: true, label: "Notes" });
  let redaction = { redacted: false, kinds: [] };
  if (notes.error) errors.notes = notes.error;
  else if (notes.value) {
    redaction = redactSecrets(notes.value);
    lead.notes = redaction.text;
  } else lead.notes = null;

  const phone = normalizePhone(body.phone);
  if (phone.error) errors.phone = phone.error;
  else lead.phone = phone.phone;

  if (body.website === undefined || body.website === null || body.website === "") lead.website = null;
  else {
    const { host, error } = normalizeDomain(typeof body.website === "string" ? body.website : "");
    if (error) errors.website = error;
    else lead.website = host;
  }

  if (body.industry === undefined || body.industry === null || body.industry === "") lead.industry = null;
  else if (typeof body.industry === "string" && Object.hasOwn(INDUSTRIES, body.industry)) lead.industry = body.industry;
  else errors.industry = "Please pick an industry from the list.";

  if (body.grade === undefined || body.grade === null || body.grade === "") lead.grade = null;
  else if (typeof body.grade === "string" && /^[ABCDF]$/.test(body.grade)) lead.grade = body.grade;
  else errors.grade = "Grade must be A, B, C, D or F.";

  if (typeof body.outcome === "string" && Object.hasOwn(OUTCOMES, body.outcome)) lead.outcome = body.outcome;
  else errors.outcome = "Please pick an outcome.";

  if (body.follow_up_on === undefined || body.follow_up_on === null || body.follow_up_on === "") lead.follow_up_on = null;
  else if (typeof body.follow_up_on === "string" && validDate(body.follow_up_on)) lead.follow_up_on = body.follow_up_on;
  else errors.follow_up_on = "Please enter a valid follow-up date.";

  if (body.follow_up_at === undefined || body.follow_up_at === null || body.follow_up_at === "") lead.follow_up_at = null;
  else if (typeof body.follow_up_at === "string" && TIME_RE.test(body.follow_up_at)) lead.follow_up_at = body.follow_up_at;
  else errors.follow_up_at = "Please enter a time like 14:30.";

  const pr = body.priority === undefined || body.priority === null || body.priority === "" ? 2 : Number(body.priority);
  if ([1, 2, 3].includes(pr)) lead.priority = pr;
  else errors.priority = "Priority must be high, normal or low.";

  const dur = body.duration_sec === undefined || body.duration_sec === null || body.duration_sec === "" ? null : Number(body.duration_sec);
  if (dur === null || (Number.isInteger(dur) && dur >= 0 && dur <= 4 * 3600)) lead.duration_sec = dur;
  else errors.duration_sec = "Call length is out of range.";

  if (body.state === undefined || body.state === null || body.state === "") lead.state = null;
  else if (typeof body.state === "string" && validState(body.state.toUpperCase())) lead.state = body.state.toUpperCase();
  else errors.state = "Please pick a US state from the list.";

  if (body.booked_for === undefined || body.booked_for === null || body.booked_for === "") lead.booked_for = null;
  else if (typeof body.booked_for === "string" && validDate(body.booked_for)) lead.booked_for = body.booked_for;
  else errors.booked_for = "Please enter a valid audit date.";
  if (lead.outcome !== "audit_booked") lead.booked_for = null; // only a booked lead has an audit date

  // A do-not-call or booked lead has nothing left to follow up on.
  if (lead.outcome === "do_not_call") {
    lead.follow_up_on = null;
    lead.follow_up_at = null;
  }

  if (Object.keys(errors).length) return { errors };
  return { lead, redacted: redaction.redacted, kinds: redaction.kinds };
}

export function validateCaller(body) {
  const errors = {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(email)) errors.email = "Please enter a valid email address.";
  const first = text(body.first_name, LIMITS.first_name, { required: true, label: "First name" });
  if (first.error) errors.first_name = first.error;
  if (Object.keys(errors).length) return { errors };
  return { caller: { email, first_name: first.value } };
}

/* Positive integer id from a URL segment or body, else null. */
export function validId(v) {
  const s = String(v ?? "");
  if (!/^[1-9]\d{0,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

/* ------------------------------------------------------------------ profile */
const NAME_RE = /^[\p{L}][\p{L}\p{M}'’.-]{0,29}$/u; // one first name: letters, apostrophes, hyphens

/* A caller's scheduling link: https only, no credentials, no odd ports, at most 200 characters.
   It's shown to the caller and pasted into email drafts, never fetched by the server. */
export function bookingUrl(v) {
  if (v === null || v === "") return { value: null };
  if (typeof v !== "string") return { error: "Booking link must be text." };
  const s = v.trim();
  const bad = { error: "Use a full https:// link to your booking page, up to 200 characters." };
  if (!s || s.length > 200 || /[\s<>"'`]/.test(s)) return bad;
  let u;
  try {
    u = new URL(s);
  } catch {
    return bad;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || !u.hostname.includes(".")) return bad;
  return { value: u.href };
}

/* body: { display_name, bio, daily_goal, work_start, work_end, booking_url }; limits: { min, max } from admin.
   Only the fields present are validated and returned. Returns { profile, redacted } or { errors }. */
export function validateProfile(body, limits) {
  const errors = {};
  const profile = {};
  let redacted = false;
  if (body.display_name !== undefined) {
    const s = typeof body.display_name === "string" ? cleanText(body.display_name) : null;
    if (s === null) errors.display_name = "Display name must be text.";
    else if (!s) profile.display_name = null;
    else if (!NAME_RE.test(s)) errors.display_name = "Use one first name: letters only, up to 30 characters.";
    else profile.display_name = s;
  }
  if (body.bio !== undefined) {
    const t = text(body.bio, 140, { label: "Bio" });
    if (t.error) errors.bio = t.error;
    else if (t.value) {
      const r = redactSecrets(t.value);
      profile.bio = r.text;
      redacted = r.redacted;
    } else profile.bio = null;
  }
  if (body.daily_goal !== undefined) {
    if (body.daily_goal === null || body.daily_goal === "") profile.daily_goal = null;
    else {
      const n = Number(body.daily_goal);
      if (!Number.isInteger(n) || n < limits.min || n > limits.max) errors.daily_goal = `Your goal must be ${limits.min} to ${limits.max} conversations a day.`;
      else profile.daily_goal = n;
    }
  }
  for (const k of ["work_start", "work_end"]) {
    if (body[k] === undefined) continue;
    if (body[k] === null || body[k] === "") profile[k] = null;
    else if (typeof body[k] === "string" && TIME_RE.test(body[k])) profile[k] = body[k];
    else errors[k] = "Please enter a time like 09:00.";
  }
  if (body.booking_url !== undefined) {
    const b = bookingUrl(body.booking_url);
    if (b.error) errors.booking_url = b.error;
    else profile.booking_url = b.value;
  }
  const start = profile.work_start;
  const end = profile.work_end;
  if (!errors.work_start && !errors.work_end && (start || end)) {
    if (!start || !end) errors[start ? "work_end" : "work_start"] = "Set both a start and an end time, or neither.";
    else if (start >= end) errors.work_end = "The end time must be after the start time.";
  }
  if (Object.keys(errors).length) return { errors };
  if (!Object.keys(profile).length) return { errors: { _: "Nothing to change." } };
  return { profile, redacted };
}

/* A short line of free text (shout-outs, complaint notes): cleaned, one line, redacted. */
export function shortText(value, max, label, { required = true } = {}) {
  const t = text(value, max, { required, label });
  if (t.error) return { error: t.error };
  if (!t.value) return { value: null };
  const r = redactSecrets(t.value);
  return { value: r.text, redacted: r.redacted };
}
