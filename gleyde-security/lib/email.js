/* Sends plain-text email through Resend. Recipients and subject are built by our code
   from validated values only; nothing user-typed goes into headers unvalidated.

   When a send fails, logEmailFailure() writes ONE structured line to the Pages log
   (Workers & Pages -> gleyde-security -> Logs, or `wrangler pages deployment tail`) saying which
   step failed and the most likely fix. It never logs the API key, the message text, or full
   email addresses (they are masked), so the log is safe to share. */
export const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const emailConfigured = (env) => Boolean(env.RESEND_API_KEY && env.CONTACT_FROM_EMAIL);

/* "Gleyde <hello@gleyde.com>" or "hello@gleyde.com" -> the bare address, or "" if neither. */
export function senderAddress(from) {
  const s = String(from || "").trim();
  const m = s.match(/^[^<>]*<([^<>\s]+)>$/);
  const addr = (m ? m[1] : s).toLowerCase();
  return EMAIL_RE.test(addr) ? addr : "";
}

export const splitRecipients = (v) =>
  String(v || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/* Masks anything that looks like an email address or a Resend key before it reaches a log. */
export function redact(value) {
  return String(value ?? "")
    .replace(/re_[A-Za-z0-9_]{6,}/g, "re_[redacted]")
    .replace(/\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "$1***@$2")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 300);
}

/* Which required settings are missing or malformed (names only, never values). */
export function emailConfigProblems(env, { needTo = false } = {}) {
  const problems = [];
  if (!env.RESEND_API_KEY) problems.push("RESEND_API_KEY is not set");
  else if (!/^re_/.test(String(env.RESEND_API_KEY))) problems.push("RESEND_API_KEY doesn't look like a Resend key (they start with re_)");
  if (!env.CONTACT_FROM_EMAIL) problems.push("CONTACT_FROM_EMAIL is not set");
  else if (!senderAddress(env.CONTACT_FROM_EMAIL)) problems.push('CONTACT_FROM_EMAIL is not a valid sender (use name@yourdomain.com or "Gleyde <name@yourdomain.com>")');
  if (needTo) {
    const to = splitRecipients(env.CONTACT_TO_EMAIL);
    if (!to.length) problems.push("CONTACT_TO_EMAIL is not set");
    else if (to.some((a) => !EMAIL_RE.test(a))) problems.push("CONTACT_TO_EMAIL has an invalid address (comma-separate several)");
  }
  return problems;
}

/* The likely cause for each Resend status, in plain words. */
const RESEND_HINTS = {
  400: "Resend rejected the request format.",
  401: "RESEND_API_KEY is wrong or was deleted. Create a new key in Resend (Sending access) and update the Pages secret.",
  403: "The sending domain isn't verified in Resend, or the key is restricted to another domain. In Resend -> Domains, gleyde.com must show Verified and CONTACT_FROM_EMAIL must use that domain. (onboarding@resend.dev can only send to your own Resend login email.)",
  404: "Resend endpoint not found.",
  422: "Resend refused a field: usually CONTACT_FROM_EMAIL (wrong format or unverified domain) or CONTACT_TO_EMAIL.",
  429: "Resend rate limit or daily quota reached. Check the plan's limits in Resend.",
  500: "Resend had an internal error. Usually temporary.",
};

export function explainResend(status, bodyText) {
  let detail = "";
  try {
    const j = JSON.parse(bodyText);
    detail = [j?.name, j?.message].filter(Boolean).join(": ");
  } catch {
    detail = bodyText || "";
  }
  return {
    status,
    hint: RESEND_HINTS[status] || (status >= 500 ? RESEND_HINTS[500] : "Unexpected response from Resend."),
    resend: redact(detail),
  };
}

export function logEmailFailure(where, reason, info = {}) {
  const safe = {};
  // "hint" and "problems" are our own fixed text; everything else is redacted.
  for (const [k, v] of Object.entries(info)) {
    if (k === "hint" || k === "problems") safe[k] = v;
    else safe[k] = Array.isArray(v) ? v.map(redact) : typeof v === "number" ? v : redact(v);
  }
  console.error(JSON.stringify({ event: "email_send_failed", where, reason, ...safe }));
}

/* Returns true when Resend accepted the email. On failure it logs why (see above) and returns false. */
export async function sendPlainEmail(env, { to, subject, text, replyTo }, where = "email") {
  const problems = emailConfigProblems(env);
  if (problems.length) {
    logEmailFailure(where, "config", { problems });
    return false;
  }
  const recipients = (Array.isArray(to) ? to : [to]).map((a) => String(a).trim()).filter(Boolean);
  if (!recipients.length) {
    logEmailFailure(where, "config", { problems: ["no recipient"] });
    return false;
  }
  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: String(env.CONTACT_FROM_EMAIL).trim(),
        to: recipients,
        subject: String(subject).replace(/[\r\n]+/g, " ").slice(0, 150),
        text,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
  } catch (err) {
    logEmailFailure(where, "network", { error: err?.name || "Error", hint: "Couldn't reach api.resend.com. Usually temporary." });
    return false;
  }
  if (res.ok) return true;
  const body = await res.text().catch(() => "");
  logEmailFailure(where, "resend_rejected", explainResend(res.status, body));
  return false;
}
