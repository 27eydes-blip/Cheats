// Outbound email through Resend (https://resend.com), the simplest provider that works from Workers.
// Needs env.RESEND_API_KEY (secret) and env.EMAIL_FROM (a sender on a domain verified in Resend).
// Without them nothing is sent, and callers of this function must have saved the data elsewhere
// first (contact messages and meetings are always stored in D1 and shown in the Command Center).

export function emailConfigured(env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

// attachments: [{ filename, content (string), contentType }]
export async function sendEmail(env, { to, subject, text, html, replyTo, attachments }, fetchImpl = fetch) {
  if (!emailConfigured(env)) return { sent: false, error: 'email not configured' };
  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: Array.isArray(to) ? to : [to],
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        html,
        reply_to: replyTo || undefined,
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
