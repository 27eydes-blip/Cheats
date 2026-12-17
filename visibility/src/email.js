import { BRAND } from './config.js';

// Outbound email through Resend (https://resend.com), the simplest provider that works from Workers.
// Needs env.RESEND_API_KEY (secret) and env.EMAIL_FROM (a sender on a domain verified in Resend).
// Without them nothing is sent, and callers of this function must have saved the data elsewhere
// first (contact messages and meetings are always stored in D1 and shown in the Command Center).

export function emailConfigured(env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

// Founders' own addresses become the joint inbox (BRAND.ownersInbox), unless ownersDirect is set.
// Duplicates are dropped, so a list that already holds the joint inbox gets one copy.
export function recipients(to, { ownersDirect = false } = {}) {
  const founders = new Set(BRAND.presenterEmails.map((e) => e.toLowerCase()));
  const out = [];
  for (const raw of Array.isArray(to) ? to : [to]) {
    const a = String(raw || '').trim();
    if (!a) continue;
    const addr = !ownersDirect && founders.has(a.toLowerCase()) ? BRAND.ownersInbox : a;
    if (!out.some((x) => x.toLowerCase() === addr.toLowerCase())) out.push(addr);
  }
  return out;
}

// attachments: [{ filename, content (string), contentType }]
export async function sendEmail(env, { to, subject, text, html, replyTo, attachments, ownersDirect }, fetchImpl = fetch) {
  if (!emailConfigured(env)) return { sent: false, error: 'email not configured' };
  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: recipients(to, { ownersDirect }),
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        html,
        // Tristan (2026-12-17): noreply@ has no inbox, so replies go to the founders' shared info@ unless a caller of this sets another
        reply_to: replyTo || BRAND.contactEmail,
        attachments: attachments?.map((a) => ({ filename: a.filename, content: btoa(unescape(encodeURIComponent(a.content))), content_type: a.contentType })),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) return { sent: false, error: `provider answered HTTP ${r.status}` };
    return { sent: true };
  } catch (e) {
    return { sent: false, error: e.name === 'TimeoutError' ? 'timed out' : 'request failed' };
  }
}
