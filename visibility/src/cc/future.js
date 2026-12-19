// Owners' Future page (GET /api/cc/future and the routes below, owners only; UI at /team/#/future).
// A to-do list of what Sam and Tristan plan to do later, kept in order (Tristan, Dec 19 2026):
// - one list with everything, plus the same tasks split into a Free list and a Paid list
// - adding a task: only the name is required; free or paid is a drop-down; every other box is optional
// - tasks move up or down; done tasks drop to a Done list and can be brought back
// - a "Clients need" list (Dec 19 2026): client work, added by itself (GET /future/clients, client-needs.js)
// - a bigger task holds its own list of steps (added, ticked off, renamed, moved, removed) instead of
//   being split into separate tasks
// Callers never reach this file: api.js checks for an owner before handing a request here.

import { HttpError, readJson, str, json } from '../http.js';
import { clientNeeds } from './client-needs.js';

export const MAX_STEPS = 100;
export const FUTURE_KINDS = ['free', 'paid'];
// The optional boxes on a task: [key, label, max length, long text?]. The page draws its form from this list.
export const FUTURE_FIELDS = [
  ['details', 'What it is', 2000, true],
  ['why', 'Why we want it', 2000, true],
  ['cost', 'Cost (how much, how often)', 200, false],
  ['who', 'Who does it', 200, false],
  ['timing', 'When', 200, false],
  ['timeNeeded', 'Time it takes', 200, false],
  ['needs', 'Needs first', 1000, false],
  ['tools', 'Tools, services or accounts', 1000, false],
  ['links', 'Links', 1000, false],
  ['notes', 'Notes', 4000, true],
];
const COLS = { details: 'details', why: 'why', cost: 'cost', who: 'who', timing: 'timing', timeNeeded: 'time_needed', needs: 'needs', tools: 'tools', links: 'links', notes: 'notes' };

let ready = false;
export async function ensureFutureSchema(env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS future_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, position INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'free',
    details TEXT, why TEXT, cost TEXT, who TEXT, timing TEXT, time_needed TEXT, needs TEXT, tools TEXT, links TEXT, notes TEXT,
    done_at INTEGER, done_by INTEGER, created_by INTEGER, created_at INTEGER NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS future_tasks_position ON future_tasks (position)').run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS future_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, position INTEGER NOT NULL, name TEXT NOT NULL,
    done_at INTEGER, done_by INTEGER, created_by INTEGER, created_at INTEGER NOT NULL)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS future_steps_task ON future_steps (task_id, position)').run();
  ready = true;
}

const shape = (r) => {
  const o = { id: r.id, position: r.position, name: r.name, kind: r.kind, doneAt: r.done_at || null, doneBy: r.done_name || null,
    createdAt: r.created_at, createdBy: r.created_name || null, updatedAt: r.updated_at };
  for (const [k, c] of Object.entries(COLS)) o[k] = r[c] || '';
  return o;
};

export async function futureData(env) {
  const { results } = await env.DB.prepare(`SELECT f.*, c.name AS created_name, d.name AS done_name FROM future_tasks f
    LEFT JOIN users c ON c.id = f.created_by LEFT JOIN users d ON d.id = f.done_by ORDER BY f.position, f.id`).all();
  const tasks = results.map(shape);
  const { results: steps } = await env.DB.prepare('SELECT id, task_id, name, done_at FROM future_steps ORDER BY task_id, position, id').all();
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) t.steps = [];
  for (const x of steps) byTask.get(x.task_id)?.steps.push({ id: x.id, name: x.name, doneAt: x.done_at || null });
  return { tasks, fields: FUTURE_FIELDS.map(([key, label, max, long]) => ({ key, label, max, long })), kinds: FUTURE_KINDS };
}

// Checks a task's boxes. full = a new task (name required); otherwise only the boxes sent change.
function checkTask(b, full) {
  const out = {};
  if (full || 'name' in b) {
    const name = str(b.name, 200);
    if (!name) throw new HttpError(400, 'Give the task a name.');
    out.name = name;
  }
  if (full || 'kind' in b) {
    const kind = b.kind == null || b.kind === '' ? 'free' : String(b.kind);
    if (!FUTURE_KINDS.includes(kind)) throw new HttpError(400, 'Pick Free or Paid.');
    out.kind = kind;
  }
  for (const [key, , max] of FUTURE_FIELDS) {
    if (!(key in b) && !full) continue;
    const v = b[key];
    if (v != null && typeof v !== 'string') throw new HttpError(400, 'Every box takes text.');
    out[COLS[key]] = str(v || '', max) || null;
  }
  return out;
}

// Steps sent with a new task: a list of names; blank lines are dropped.
function checkSteps(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new HttpError(400, 'Steps must be a list.');
  const out = list.map((x) => (typeof x === 'string' ? str(x, 300) : '')).filter(Boolean);
  if (out.length > MAX_STEPS) throw new HttpError(400, `Up to ${MAX_STEPS} steps per task.`);
  return out;
}
const stepName = (v) => { const n = str(v, 300); if (!n) throw new HttpError(400, 'Give the step a name.'); return n; };

const getTask = async (env, id) => {
  const t = await env.DB.prepare('SELECT * FROM future_tasks WHERE id = ?').bind(id).first();
  if (!t) throw new HttpError(404, 'That task is gone. Refresh the page.');
  return t;
};

export async function handleFuture(req, env, path, method, me, log) {
  await ensureFutureSchema(env);
  const t = Date.now();
  if (path === '/future' && method === 'GET') return json({ ok: true, ...(await futureData(env)) });
  // the "Clients need" list: each active client's open tasks, with this month's work added by itself
  // (src/cc/client-needs.js). Ticking and adding go through the client routes (/clients/<id>/tasks).
  if (path === '/future/clients' && method === 'GET') return json({ ok: true, ...(await clientNeeds(env)) });
  if (path === '/future' && method === 'POST') {
    const b = (await readJson(req)) || {};
    const v = checkTask(b, true);
    // new tasks go to the end of the list unless "Put it at the top" was ticked
    const edge = await env.DB.prepare(`SELECT ${b.top ? 'MIN' : 'MAX'}(position) AS p FROM future_tasks`).first();
    const position = edge?.p == null ? 1 : b.top ? edge.p - 1 : edge.p + 1;
    const cols = Object.keys(v);
    const r = await env.DB.prepare(`INSERT INTO future_tasks (position, ${cols.join(', ')}, created_by, created_at, updated_by, updated_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?, ?, ?, ?)`)
      .bind(position, ...cols.map((c) => v[c]), me.id, t, me.id, t).run();
    const id = r.meta?.last_row_id;
    const steps = checkSteps(b.steps);
    if (steps.length && id) await env.DB.batch(steps.map((name, i) => env.DB.prepare('INSERT INTO future_steps (task_id, position, name, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, i + 1, name, me.id, t)));
    await log('future_added', v.name, v.kind);
    return json({ ok: true, id: id ?? null, message: `Added “${v.name}”.` });
  }
  let p;
  if ((p = /^\/future\/(\d+)$/.exec(path)) && method === 'PATCH') {
    const task = await getTask(env, Number(p[1]));
    const b = (await readJson(req)) || {};
    const v = checkTask(b, false);
    if (typeof b.done === 'boolean') { v.done_at = b.done ? task.done_at || t : null; v.done_by = b.done ? task.done_by || me.id : null; }
    const cols = Object.keys(v);
    if (!cols.length) throw new HttpError(400, 'Nothing to save.');
    await env.DB.prepare(`UPDATE future_tasks SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`)
      .bind(...cols.map((c) => v[c]), me.id, t, task.id).run();
    const name = v.name || task.name;
    if (typeof b.done === 'boolean') {
      await log(b.done ? 'future_done' : 'future_reopened', name, null);
      return json({ ok: true, message: b.done ? `“${name}” marked done.` : `“${name}” is back on the list.` });
    }
    await log('future_edited', name, cols.join(', '));
    return json({ ok: true, message: `Saved “${name}”.` });
  }
  // Move a task one place up or down. With kind set (the Free or Paid list), it swaps with the nearest
  // task of that kind, so every list keeps the same order.
  if ((p = /^\/future\/(\d+)\/move$/.exec(path)) && method === 'POST') {
    const task = await getTask(env, Number(p[1]));
    const b = (await readJson(req)) || {};
    if (b.dir !== 'up' && b.dir !== 'down') throw new HttpError(400, 'Move up or down.');
    const kind = b.kind == null || b.kind === '' ? null : String(b.kind);
    if (kind && !FUTURE_KINDS.includes(kind)) throw new HttpError(400, 'Pick Free or Paid.');
    const up = b.dir === 'up';
    const other = await env.DB.prepare(`SELECT id, position FROM future_tasks WHERE done_at IS NULL AND id != ?${kind ? ' AND kind = ?' : ''}
      AND (position ${up ? '<' : '>'} ? OR (position = ? AND id ${up ? '<' : '>'} ?)) ORDER BY position ${up ? 'DESC' : 'ASC'}, id ${up ? 'DESC' : 'ASC'} LIMIT 1`)
      .bind(...[task.id, ...(kind ? [kind] : []), task.position, task.position, task.id]).first();
    if (!other) return json({ ok: true, message: up ? 'Already first.' : 'Already last.' });
    // equal positions can't swap into a new order, so nudge the moving task past its neighbour
    const [a, z] = other.position === task.position ? [task.position + (up ? -1 : 1), other.position] : [other.position, task.position];
    await env.DB.batch([
      env.DB.prepare('UPDATE future_tasks SET position = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(a, me.id, t, task.id),
      env.DB.prepare('UPDATE future_tasks SET position = ? WHERE id = ?').bind(z, other.id),
    ]);
    return json({ ok: true, message: `Moved “${task.name}” ${up ? 'up' : 'down'}.` });
  }
  // ---- steps inside a task ----
  if ((p = /^\/future\/(\d+)\/steps$/.exec(path)) && method === 'POST') {
    const task = await getTask(env, Number(p[1]));
    const b = (await readJson(req)) || {};
    const name = stepName(b.name);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(position) AS p FROM future_steps WHERE task_id = ?').bind(task.id).first();
    if ((n?.n || 0) >= MAX_STEPS) throw new HttpError(400, `Up to ${MAX_STEPS} steps per task.`);
    await env.DB.prepare('INSERT INTO future_steps (task_id, position, name, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(task.id, (n?.p || 0) + 1, name, me.id, t).run();
    await env.DB.prepare('UPDATE future_tasks SET updated_by = ?, updated_at = ? WHERE id = ?').bind(me.id, t, task.id).run();
    return json({ ok: true, message: `Step added to “${task.name}”.` });
  }
  if ((p = /^\/future\/(\d+)\/steps\/(\d+)(\/move)?$/.exec(path))) {
    const task = await getTask(env, Number(p[1]));
    const step = await env.DB.prepare('SELECT * FROM future_steps WHERE id = ? AND task_id = ?').bind(Number(p[2]), task.id).first();
    if (!step) throw new HttpError(404, 'That step is gone. Refresh the page.');
    if (p[3] && method === 'POST') {
      const b = (await readJson(req)) || {};
      if (b.dir !== 'up' && b.dir !== 'down') throw new HttpError(400, 'Move up or down.');
      const up = b.dir === 'up';
      const other = await env.DB.prepare(`SELECT id, position FROM future_steps WHERE task_id = ? AND id != ? AND (position ${up ? '<' : '>'} ? OR (position = ? AND id ${up ? '<' : '>'} ?)) ORDER BY position ${up ? 'DESC' : 'ASC'}, id ${up ? 'DESC' : 'ASC'} LIMIT 1`)
        .bind(task.id, step.id, step.position, step.position, step.id).first();
      if (!other) return json({ ok: true, message: up ? 'Already the first step.' : 'Already the last step.' });
      const [a, z] = other.position === step.position ? [step.position + (up ? -1 : 1), other.position] : [other.position, step.position];
      await env.DB.batch([
        env.DB.prepare('UPDATE future_steps SET position = ? WHERE id = ?').bind(a, step.id),
        env.DB.prepare('UPDATE future_steps SET position = ? WHERE id = ?').bind(z, other.id),
      ]);
      return json({ ok: true, message: `Moved the step ${up ? 'up' : 'down'}.` });
    }
    if (!p[3] && method === 'PATCH') {
      const b = (await readJson(req)) || {};
      const sets = [], vals = [];
      if ('name' in b) { sets.push('name = ?'); vals.push(stepName(b.name)); }
      if (typeof b.done === 'boolean') { sets.push('done_at = ?', 'done_by = ?'); vals.push(b.done ? step.done_at || t : null, b.done ? step.done_by || me.id : null); }
      if (!sets.length) throw new HttpError(400, 'Nothing to save.');
      await env.DB.prepare(`UPDATE future_steps SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, step.id).run();
      await env.DB.prepare('UPDATE future_tasks SET updated_by = ?, updated_at = ? WHERE id = ?').bind(me.id, t, task.id).run();
      const nm = 'name' in b ? str(b.name, 300) : step.name;
      return json({ ok: true, message: typeof b.done === 'boolean' ? `Step “${nm}” ${b.done ? 'done' : 'not done'}.` : 'Step saved.' });
    }
    if (!p[3] && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM future_steps WHERE id = ?').bind(step.id).run();
      return json({ ok: true, message: `Step “${step.name}” removed.` });
    }
  }
  if ((p = /^\/future\/(\d+)$/.exec(path)) && method === 'DELETE') {
    const task = await getTask(env, Number(p[1]));
    await env.DB.batch([env.DB.prepare('DELETE FROM future_steps WHERE task_id = ?').bind(task.id), env.DB.prepare('DELETE FROM future_tasks WHERE id = ?').bind(task.id)]);
    await log('future_deleted', task.name, task.kind);
    return json({ ok: true, message: `Deleted “${task.name}”.` });
  }
  throw new HttpError(404, 'Not found.');
}
