// Cloudflare Pages Function: POST /api/contact
//
// 1. Verifies the Cloudflare Turnstile token on the server (spam protection).
// 2. Validates the fields and drops bot submissions (honeypot).
// 3. Emails the message to the parents through Resend (https://resend.com).
//
// Secrets: set these in Cloudflare Pages > Settings > Variables and Secrets (type "Secret").
// Nothing here ends up in the public page.
//   TURNSTILE_SECRET_KEY  Turnstile secret key
//   RESEND_API_KEY        Resend API key
//   CONTACT_TO_EMAIL      parents' email (comma-separate for more than one)
//   CONTACT_FROM_EMAIL    sender on a domain verified in Resend, e.g. "Emmett Eyde Website <contact@emmetteyde.com>"

const ROLES = ["College coach", "High school / AAU coach", "Recruiting service", "Media", "Other"];
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const clean = (v, max) =>
  String(v ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
const oneLine = (s) => s.replace(/[\r\n]+/g, " ");

async function handlePost(request, env) {
  // Only accept posts from this site's own pages.
  const origin = request.headers.get("origin");
  let sameSite = true;
  try {
    sameSite = !origin || new URL(origin).host === new URL(request.url).host;
  } catch {
    sameSite = false;
  }
  if (!sameSite) {
    return json({ ok: false, error: "Not allowed." }, 403);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "Invalid form submission." }, 400);
  }

  // Honeypot: real people never fill this hidden field. Pretend success to bots.
  if (clean(form.get("website"), 200)) return json({ ok: true });

  const name = oneLine(clean(form.get("name"), 100));
  const email = oneLine(clean(form.get("email"), 200));
  const role = clean(form.get("role"), 60);
  const organization = oneLine(clean(form.get("organization"), 150));
  const message = clean(form.get("message"), 3000);
  const token = clean(form.get("cf-turnstile-response"), 2048);

  if (!name) return json({ ok: false, error: "Please enter your name." }, 400);
  if (!EMAIL_RE.test(email)) return json({ ok: false, error: "Please enter a valid email address." }, 400);
  if (!ROLES.includes(role)) return json({ ok: false, error: "Please choose who you are." }, 400);
  if (message.length < 10) return json({ ok: false, error: "Please write a slightly longer message." }, 400);
  if (!token) return json({ ok: false, error: "Please complete the verification check." }, 400);

  if (!env.TURNSTILE_SECRET_KEY || !env.RESEND_API_KEY || !env.CONTACT_TO_EMAIL || !env.CONTACT_FROM_EMAIL) {
    console.error("contact: missing secrets");
    return json({ ok: false, error: "The contact form isn't set up yet. Please try again later." }, 503);
  }

  // Turnstile server-side verification
  const verify = new FormData();
  verify.append("secret", env.TURNSTILE_SECRET_KEY);
  verify.append("response", token);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) verify.append("remoteip", ip);
  verify.append("idempotency_key", crypto.randomUUID());
  let outcome;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: verify });
    outcome = await r.json();
  } catch {
    return json({ ok: false, error: "Verification service unavailable. Please try again." }, 502);
  }
  if (!outcome.success) {
    return json({ ok: false, error: "Verification failed. Please try again." }, 403);
  }
  // In production, make sure the token was issued for this site (test keys report "example.com").
  if (env.SITE_HOSTNAME && outcome.hostname && outcome.hostname !== env.SITE_HOSTNAME) {
    return json({ ok: false, error: "Verification failed. Please try again." }, 403);
  }

  const subject = `Website message from ${name} (${role}${organization ? `, ${organization}` : ""})`;
  const text = [
    `New message from ${new URL(request.url).host}`,
    ``,
    `Name: ${name}`,
    `Email: ${email}`,
    `Role: ${role}`,
    `Organization: ${organization || "-"}`,
    ``,
    message,
    ``,
    `---`,
    `Reply to this email to answer ${name} directly.`,
  ].join("\n");

  const send = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.CONTACT_FROM_EMAIL,
      to: env.CONTACT_TO_EMAIL.split(",").map((s) => s.trim()).filter(Boolean),
      reply_to: email,
      subject: oneLine(subject).slice(0, 200),
      text,
    }),
  });
  if (!send.ok) {
    console.error("contact: email send failed", send.status, await send.text().catch(() => ""));
    return json({ ok: false, error: "Your message couldn't be sent. Please try again later." }, 502);
  }

  return json({ ok: true });
}

export function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);
  return handlePost(request, env);
}
