// "Clients need": the to-do list of client work on the owners' Future tab (Tristan, Dec 19 2026).
// It is every active client's open tasks (the same tasks as each client's Tasks tab), and the site adds
// tasks to it by itself:
// - each month, for each active client: run the website check, paste the AI answers (when the client has
//   AI answers are tracked: some were pasted before), check the listings by hand (when we look after their
//   listings: a Bing, Apple, Facebook or Yelp listing was checked before), and send last month's report
//   (no report goes out on its own). Starter clients, whose plan has no AI tracking or listings, get neither.
// - missing details that block the work: their website, and the contact email reports go to
// An added task is ticked off by itself as soon as the work shows up in the client's data (a check run this
// month, a report sent...), and owners can tick or delete it like any task. Each one is added only once:
// client_auto_tasks remembers it, so a task an owner deleted does not come back.
// Added tasks are for owners only (show_client = 0): clients never see them on their report or login.

import { CLIENT_TOOLKIT } from '../config.js';
import { ensureClientSchema, monthOf, prevMonth, monthLabel, shape } from './clients.js';

const listingKeys = () => Object.keys(CLIENT_TOOLKIT.listingSites).filter((k) => k !== 'google'); // Google comes from the site check

// What one client needs now: [{ key, title, done }]. Pure, so it is easy to test.
// facts: { now, auditMonths: Set of months with a website check, answered (this month), everAnswered, reportSent (last month) }
export function needsFor(c, facts) {
  const month = monthOf(facts.now), prev = prevMonth(month), name = monthLabel(month);
  const sh = shape(c);
  const out = [
    { key: 'setup:website', title: 'Add their website in Settings', done: Boolean(sh.website) },
    { key: 'setup:email', title: 'Add the client\u2019s contact email in Settings (reports go there)', done: Boolean(sh.contactEmail) },
  ];
  if (sh.website) out.push({ key: `check:${month}`, title: `${name}: run the website check and the speed check`, done: facts.auditMonths.has(month) });
  const expected = sh.questions.length * sh.apps.length;
  if (expected && facts.everAnswered) out.push({ key: `ai:${month}`, title: `${name}: paste the AI answers (${expected} in all)`, done: facts.answered >= expected });
  const sites = listingKeys();
  const checked = sites.filter((k) => sh.listings[k]?.checkedAt && monthOf(sh.listings[k].checkedAt) === month).length;
  if (sites.some((k) => sh.listings[k]?.checkedAt)) out.push({ key: `listings:${month}`, title: `${name}: check the listings by hand (Bing, Apple, Facebook, Yelp)`, done: checked >= sites.length });
  // last month's report, once they have been a client for a whole month
  if (monthOf(sh.createdAt) < month) out.push({ key: `report:${prev}`, title: `Send the ${monthLabel(prev)} report`, done: Boolean(facts.reportSent) });
  return out;
}

// Add what each active client needs (or one client's, with clientId) and tick off what got done.
export async function syncClientNeeds(env, now = Date.now(), clientId = null) {
  await ensureClientSchema(env);
  const month = monthOf(now), prev = prevMonth(month);
  const clients = (await env.DB.prepare(`SELECT * FROM clients WHERE active = 1${clientId ? ' AND id = ?' : ''}`).bind(...(clientId ? [clientId] : [])).all()).results;
  if (!clients.length) return { added: 0, ticked: 0 };
  const ids = clients.map((c) => c.id), q = ids.map(() => '?').join(',');
  const audits = (await env.DB.prepare(`SELECT client_id, created_at FROM client_audits WHERE client_id IN (${q})`).bind(...ids).all()).results;
  const answers = (await env.DB.prepare(`SELECT client_id, SUM(month = ?) AS n, COUNT(*) AS ever FROM client_answers WHERE client_id IN (${q}) GROUP BY client_id`).bind(month, ...ids).all()).results;
  const reports = (await env.DB.prepare(`SELECT client_id FROM client_reports WHERE month = ? AND sent_at IS NOT NULL AND client_id IN (${q})`).bind(prev, ...ids).all()).results;
  const auto = (await env.DB.prepare(`SELECT a.client_id, a.key, a.task_id, t.done_at, t.id AS still FROM client_auto_tasks a LEFT JOIN client_tasks t ON t.id = a.task_id WHERE a.client_id IN (${q})`).bind(...ids).all()).results;
  let added = 0, ticked = 0;
  for (const c of clients) {
    const facts = { now, auditMonths: new Set(audits.filter((a) => a.client_id === c.id).map((a) => monthOf(a.created_at))),
      answered: answers.find((a) => a.client_id === c.id)?.n || 0, everAnswered: (answers.find((a) => a.client_id === c.id)?.ever || 0) > 0, reportSent: reports.some((r) => r.client_id === c.id) };
    for (const n of needsFor(c, facts)) {
      const have = auto.find((a) => a.client_id === c.id && a.key === n.key);
      if (have) {
        // done in the client's data: tick the task off (once; an owner can untick it on the Tasks tab)
        if (n.done && have.still && !have.done_at) { await env.DB.prepare('UPDATE client_tasks SET done_at = ? WHERE id = ? AND done_at IS NULL').bind(now, have.task_id).run(); ticked++; }
        continue;
      }
      if (n.done) continue; // nothing to do: no task
      const r = await env.DB.prepare('INSERT INTO client_tasks (client_id, title, detail, show_client, created_by, created_at) VALUES (?, ?, ?, 0, NULL, ?)').bind(c.id, n.title, null, now).run();
      await env.DB.prepare('INSERT OR IGNORE INTO client_auto_tasks (client_id, key, task_id, created_at) VALUES (?, ?, ?, ?)').bind(c.id, n.key, r.meta.last_row_id, now).run();
      added++;
    }
  }
  return { added, ticked };
}

// The "Clients need" list: every active client's open tasks, grouped by client, after the sync above.
export async function clientNeeds(env, now = Date.now()) {
  await syncClientNeeds(env, now);
  const clients = (await env.DB.prepare('SELECT id, business FROM clients WHERE active = 1 ORDER BY business COLLATE NOCASE').all()).results;
  const tasks = (await env.DB.prepare(`SELECT t.id, t.client_id, t.title, t.detail, t.show_client, t.created_at, a.key AS auto_key
    FROM client_tasks t JOIN clients c ON c.id = t.client_id AND c.active = 1 LEFT JOIN client_auto_tasks a ON a.task_id = t.id
    WHERE t.done_at IS NULL ORDER BY t.created_at, t.id`).all()).results;
  return {
    month: monthOf(now),
    clients: clients.map((c) => ({ id: c.id, business: c.business, tasks: tasks.filter((t) => t.client_id === c.id).map((t) => ({
      id: t.id, title: t.title, detail: t.detail || '', clientSees: Boolean(t.show_client), auto: Boolean(t.auto_key), createdAt: t.created_at })) })),
    open: tasks.length,
  };
}
