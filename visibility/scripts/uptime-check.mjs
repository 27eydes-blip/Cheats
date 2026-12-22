// Uptime check for gleydemarketing.com, run from outside Cloudflare by GitHub
// (.github/workflows/visibility-uptime.yml). Dec 21 2026 gaps review: if the site went down, nobody would
// know until a caller or a prospect said so.
//
// What it does: loads the home page, the team app and the health address that also asks the database.
// Each is tried up to three times, so one slow answer is not an alarm. The run fails when something is
// down, and that failed run is also how the next run knows the site was already down: Discord is told
// once when it goes down and once when it is back, never every few minutes.
//
//   node scripts/uptime-check.mjs
//   UPTIME_SITE        the site to check (default https://gleydemarketing.com)
//   UPTIME_PREVIOUS    how the last run ended: "success", "failure" or empty (the workflow passes it)
//   DISCORD_OWNERS_WEBHOOK   optional: the #owners webhook, as a GitHub Actions secret. Without it the
//                      only alarm is GitHub's own email about the failed run.

export const CHECKS = [
  { name: 'Home page', path: '/', ok: (status, text) => status === 200 && text.includes('Gleyde Marketing') },
  { name: 'Server and database', path: '/api/health?deep=1', ok: (status, text) => { try { const j = JSON.parse(text); return status === 200 && j.ok === true && j.db === true; } catch { return false; } } },
  { name: 'Team app', path: '/team/', ok: (status, text) => status === 200 && text.includes('<html') },
];
const UA = 'GleydeUptime/1.0 (uptime check; +https://gleydemarketing.com)';
const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One address, tried up to `tries` times. Returns { name, up, detail, skipped? }.
export async function checkOne(site, check, { fetchImpl = fetch, tries = 3, waitMs = 20000, timeoutMs = 15000 } = {}) {
  let detail = '';
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(waitMs);
    try {
      const r = await fetchImpl(site + check.path, { headers: { 'user-agent': UA, accept: 'text/html,application/json' }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      const text = await r.text();
      // Cloudflare asked this program to prove it is a person: that says nothing about the site being up
      if (r.headers.get('cf-mitigated')) return { name: check.name, up: true, skipped: true, detail: 'Cloudflare challenged the check, so this page could not be read' };
      if (check.ok(r.status, text)) return { name: check.name, up: true, detail: `HTTP ${r.status}` };
      detail = `HTTP ${r.status}${r.status === 200 ? ', but not the page we expect' : ''}`;
    } catch (e) {
      detail = e?.name === 'TimeoutError' ? `no answer in ${Math.round(timeoutMs / 1000)} seconds` : 'could not connect';
    }
  }
  return { name: check.name, up: false, detail };
}

export async function runChecks(site, opts = {}) {
  const results = [];
  for (const c of CHECKS) results.push(await checkOne(site, c, opts));
  return { up: results.every((r) => r.up), results };
}

// What to tell the owners, if anything: only when the state changed since the last run.
export function message(site, outcome, previous) {
  const host = site.replace(/^https?:\/\//, '');
  const wasDown = previous === 'failure';
  if (!outcome.up && !wasDown) {
    const lines = outcome.results.filter((r) => !r.up).map((r) => `• ${r.name}: ${r.detail}`);
    return [`🚨 ${host} is not answering properly (checked from outside Cloudflare, three tries each).`, ...lines, 'You will get one more message when it is back. Start with the Cloudflare status page and Workers > gleyde-visibility > Logs.'].join('\n');
  }
  if (outcome.up && wasDown) return `✅ ${host} is answering again.`;
  return null;
}

export async function tellDiscord(webhook, content, fetchImpl = fetch) {
  if (!content) return { sent: false, why: 'nothing to say' };
  if (!WEBHOOK_RE.test(String(webhook || ''))) return { sent: false, why: 'no Discord webhook secret' };
  try {
    const r = await fetchImpl(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: content.slice(0, 1900), username: 'Gleyde Alerts', allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10000) });
    return r.ok ? { sent: true } : { sent: false, why: `Discord answered HTTP ${r.status}` };
  } catch { return { sent: false, why: 'could not reach Discord' }; }
}

// run from the command line (not when a test imports this file)
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const site = (process.env.UPTIME_SITE || 'https://gleydemarketing.com').replace(/\/$/, '');
  const outcome = await runChecks(site);
  for (const r of outcome.results) console.log(`${r.up ? (r.skipped ? 'SKIP' : 'UP  ') : 'DOWN'}  ${r.name}: ${r.detail}`);
  const text = message(site, outcome, process.env.UPTIME_PREVIOUS || '');
  const told = await tellDiscord(process.env.DISCORD_OWNERS_WEBHOOK, text);
  if (text) console.log(told.sent ? 'Told the owners on Discord.' : `Not posted to Discord: ${told.why}.`);
  process.exit(outcome.up ? 0 : 1);
}
