// Public API: the free AI Visibility Check and the contact form.

import { runAudit } from './audit/index.js';
import { readJson, json, err, enforce, enforceSiteWide, rateLimit, looksLikeLink, webUrl, randomToken, str, EMAIL_RE, HttpError, ipHash as hashIp } from './http.js';
import { siteKey } from './cc/checks.js';
import { currentUser } from './cc/auth.js';
import { normPhone } from './audit/extract.js';
import { sendEmail } from './email.js';
import { BRAND, LIMITS, NEW_YEAR_RATE, PACKAGES, monthlyNow, newYearDaysLeft } from './config.js';
import { timezoneForState } from './compliance.js';
import { alertLater, clean } from './discord.js';

// saves an audit result, returns its report token
export async function saveAudit(env, result, { source = 'public', leadId = null, runBy = null, ipHash = null } = {}) {
  const token = randomToken(24);
  const i = result.input;
  await env.DB.prepare(`INSERT INTO audits (token, created_at, source, business_name, city, state, industry, website, final_url, gbp_url, score, result_json, lead_id, run_by, ip_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(token, Date.now(), source, i.name, i.city, i.state || null, i.industry, i.url, result.finalUrl, i.gbpUrl || null, result.score, JSON.stringify(result), leadId, runBy, ipHash).run();
  return token;
}

export async function handleAudit(req, env, ctx, deps = {}) {
  const body = await readJson(req);
  if (str(body.company_website, 200)) return json({ ok: false, error: 'Something went wrong. Please try again.' }, 400); // honeypot
  const consent = body.consent === true;
  const contact = { name: str(body.contactName, 100), email: str(body.email, 200).toLowerCase(), phone: str(body.phone, 40) };
  // a "name" that is really a link or an address is dropped, so it never lands in an email we send
  if (looksLikeLink(contact.name)) contact.name = '';
  if (consent) {
    const errors = {};
    if (!contact.email && !contact.phone) errors.email = 'Add an email or phone so we can send your results, or untick the box.';
    if (contact.email && !EMAIL_RE.test(contact.email)) errors.email = 'Check the email address.';
    if (contact.phone && !normPhone(contact.phone)) errors.phone = 'Enter a 10-digit US phone number.';
    if (Object.keys(errors).length) return json({ ok: false, errors }, 400);
  }
  // Tristan (2026-12-17): the owners (signed in to /team on this browser) have no limit here either
  const me = await currentUser(req, env).catch(() => null);
  const ipHash = me?.role === 'admin' ? await hashIp(req, env) : await enforce(env, req, 'audit', [[LIMITS.auditsPerIpPerDay, 86400]]);
  const result = await runAudit(body, { env, ...deps });
  if (!result.ok) return json(result, result.errors ? 400 : 422);

  let leadId = null;
  if (consent) leadId = await upsertWebsiteLead(env, result.input, contact);
  const token = await saveAudit(env, result, { source: 'public', leadId, ipHash });
  if (leadId) await env.DB.prepare('UPDATE leads SET audit_token = ?, updated_at = ? WHERE id = ?').bind(token, Date.now(), leadId).run();
  // the results email has a site-wide daily cap; past it the check still works and shows on screen
  if (consent && contact.email && (await rateLimit(env, 'all:resultmail:86400', LIMITS.resultEmailsPerDay, 86400)).ok) {
    // the business asked for its results ("Send me my results"), so email them the report link
    const results = sendEmail(env, resultsEmail(env, req, result, contact, token));
    if (ctx?.waitUntil) ctx.waitUntil(results); else await results;
  }
  if (consent && ctx?.waitUntil) {
    ctx.waitUntil(sendEmail(env, {
      to: BRAND.teamInbox,
      subject: `New AI Visibility Check lead: ${result.input.name} (${result.score ?? 'no score'})`,
      text: `${result.input.name}, ${result.input.city}\nIndustry: ${result.input.industry}\nWebsite: ${result.finalUrl}\nContact: ${contact.name} ${contact.email} ${contact.phone}\nScore: ${result.score ?? 'not scored'}\nReport: ${siteUrl(env, req)}/r/${token}`,
    }));
  }
  // owners running their own checks do not need an alert about it
  if (me?.role !== 'admin') {
    const where = [result.input.city, result.input.state].filter(Boolean).map(clean).join(', ');
    alertLater(env, ctx, `📝 Someone ran the free check: **${clean(result.input.name)}**${where ? `, ${where}` : ''} (score ${result.score ?? 'n/a'})${consent ? ', and asked for their results' : ''}\n${siteUrl(env, req)}/r/${token}`);
  }
  return json({ ok: true, token, reportUrl: `/r/${token}`, shortUrl: `/s/${token.slice(0, 8)}`, result });
}

// The results email a business gets after a free check when it ticked "Send me my results".
// While the New Year rate is on, one line says when it ends and how many days are left; gone from Feb 1.
export function newYearLine(now = Date.now()) {
  const days = newYearDaysLeft(now);
  if (days == null) return '';
  const from = Math.min(...PACKAGES.map((p) => monthlyNow(p, now)));
  const left = days === 0 ? 'last day today' : `${days} day${days === 1 ? '' : 's'} left`;
  return `${NEW_YEAR_RATE.name}: plans from $${from.toLocaleString('en-US')} a month if you sign by ${NEW_YEAR_RATE.endsLabel} (${left}), and you keep that rate for as long as you stay with us.`;
}

export function resultsEmail(env, req, result, contact, token, now = Date.now()) {
  const site = siteUrl(env, req);
  const report = `${site}/s/${token.slice(0, 8)}`;
  const fails = (result.findings || []).filter((x) => x.status === 'fail');
  const top = fails.slice(0, 3).map((x) => `- ${x.title}`).join('\n');
  const first = (contact.name || '').split(' ')[0];
  const text = `${first ? `Hi ${first},` : 'Hi,'}

Here is your free AI Visibility Check for ${result.input.name}${result.score != null ? `. Your score: ${result.score} out of 100` : ''}.

Your full report, with what we found and how to fix each item:
${report}
${top ? `\nThe biggest things holding you back:\n${top}\n` : ''}
Want us to walk you through it? Book a free 15-minute call: ${site}/book
${newYearLine(now) ? `\n${newYearLine(now)}\n` : ''}
Questions? Just reply to this email.

${BRAND.division}
${BRAND.company}, 2501 Coolidge Road, Suite 501, East Lansing, MI 48823
You got this email because you asked for your results on ${site.replace(/^https?:\/\//, '')}.`;
  return { to: contact.email, ownersDirect: true, replyTo: BRAND.contactEmail, subject: `Your AI Visibility Check: ${result.input.name}`, text };
}

async function upsertWebsiteLead(env, input, contact) {
  const now = Date.now();
  const phoneNorm = normPhone(contact.phone);
  const site = input.url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '').toLowerCase().replace(/[^a-z0-9.-]/g, '');
  // Same phone, or the very same website host. (A loose "contains" match let a check on a.co land on
  // the lead for pizza.com.) The candidates come from an index-free LIKE, then the host is compared exactly.
  const hostOf = (w) => siteKey(w).split('/')[0];
  const { results } = await env.DB.prepare(`SELECT id, phone_norm, website FROM leads WHERE (phone_norm IS NOT NULL AND phone_norm = ?) OR (? <> '' AND lower(website) LIKE ?) ORDER BY id LIMIT 50`)
    .bind(phoneNorm, site.length >= 4 ? site : '', `%${site}%`).all();
  const existing = results.find((l) => (phoneNorm && l.phone_norm === phoneNorm) || (site.length >= 4 && hostOf(l.website) === site));
  if (existing) {
    // Anyone can run the check on any business, so what they type only fills empty boxes on a lead we
    // already have. It never replaces a contact name or email the team saved. (The team notice email
    // still carries what was typed.)
    await env.DB.prepare('UPDATE leads SET consent_at = ?, updated_at = ?, email = COALESCE(NULLIF(email, \'\'), NULLIF(?, \'\')), owner = COALESCE(NULLIF(owner, \'\'), NULLIF(?, \'\')) WHERE id = ?')
      .bind(now, now, contact.email, contact.name, existing.id).run();
    return existing.id;
  }
  const r = await env.DB.prepare(`INSERT INTO leads (created_at, updated_at, source, business, owner, phone, phone_norm, email, website, city, state, timezone, industry, status, consent_at)
    VALUES (?, ?, 'website', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?)`)
    .bind(now, now, input.name, contact.name || null, contact.phone || null, phoneNorm, contact.email || null, input.url, input.city, input.state || null, timezoneForState(input.state), input.industry, now).run();
  return r.meta.last_row_id;
}

export async function handleContact(req, env, ctx) {
  const b = await readJson(req);
  if (str(b.company_website, 200)) return json({ ok: true }); // honeypot: pretend success
  const m = { name: str(b.name, 100), email: str(b.email, 200).toLowerCase(), phone: str(b.phone, 40), business: str(b.business, 120), website: str(b.website, 300), message: str(b.message, 4000) };
  const errors = {};
  if (m.name.length < 2) errors.name = 'Enter your name.';
  if (!EMAIL_RE.test(m.email)) errors.email = 'Enter a valid email address.';
  if (m.website) { const w = webUrl(m.website); if (w === null) errors.website = 'Enter a website address like example.com, or leave it empty.'; else m.website = w; }
  if (m.phone && !normPhone(m.phone)) errors.phone = 'Enter a 10-digit US phone number, or leave it empty.';
  if (m.message.length < 10) errors.message = 'Tell us a little more (at least 10 characters).';
  if (Object.keys(errors).length) return json({ ok: false, errors }, 400);
  await enforce(env, req, 'contact', [[LIMITS.contactPerIpPerHour, 3600]]);
  await enforceSiteWide(env, 'contact', LIMITS.contactMessagesPerDay, 86400, 'We could not take your message right now. Please email us instead.');
  const r = await env.DB.prepare('INSERT INTO contact_messages (created_at, name, email, phone, business, website, message) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), m.name, m.email, m.phone || null, m.business || null, m.website || null, m.message).run();
  const id = r.meta.last_row_id;
  const send = sendEmail(env, {
    to: BRAND.teamInbox,
    replyTo: m.email,
    subject: `Website message from ${m.name}${m.business ? ` (${m.business})` : ''}`,
    text: `Name: ${m.name}\nEmail: ${m.email}\nPhone: ${m.phone || '-'}\nBusiness: ${m.business || '-'}\nWebsite: ${m.website || '-'}\n\n${m.message}\n\n(Saved as message #${id} in the Command Center.)`,
  }).then((s) => (s.sent ? env.DB.prepare('UPDATE contact_messages SET emailed = 1 WHERE id = ?').bind(id).run() : null));
  if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
  return json({ ok: true });
}

export const siteUrl = (env, req) => (env.SITE_URL || new URL(req.url).origin).replace(/\/$/, '');

export { HttpError, err };
