// When someone on /team may run the free check on a lead (rules in CALLER_CHECKS, config.js), and
// reusing a recent report for the same website so it costs no new Google lookup.
import { CALLER_CHECKS } from '../config.js';

// www.Acme.com/, https://acme.com and http://acme.com/index.html are the same site
export function siteKey(url = '') {
  let u = String(url).trim().toLowerCase();
  if (!u) return '';
  u = u.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '');
  u = u.replace(/\/(index\.(html?|php))?$/, '').replace(/\/+$/, '');
  return u;
}

// the newest report for this website from the last reuseDays days, or null
export async function recentAuditFor(env, website, now = Date.now(), days = CALLER_CHECKS.reuseDays) {
  const key = siteKey(website);
  if (!key) return null;
  const host = key.split('/')[0];
  const { results } = await env.DB.prepare(`SELECT token, score, created_at, website, final_url, result_json FROM audits
    WHERE created_at > ? AND (lower(website) LIKE ? OR lower(coalesce(final_url, '')) LIKE ?) ORDER BY created_at DESC LIMIT 20`)
    .bind(now - days * 86400e3, `%${host}%`, `%${host}%`).all();
  return results.find((a) => siteKey(a.website) === key || siteKey(a.final_url) === key) || null;
}

// { ok, reason }: may this person run a new check on /team?
export function checkAccess(me) {
  if (me.role === 'admin' || CALLER_CHECKS.callersCanRun) return { ok: true, reason: null };
  return { ok: false, reason: 'Only the owners run the free check. If they have run one for this business, it shows here.' };
}
