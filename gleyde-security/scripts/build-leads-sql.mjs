/* Builds leads-import.sql: a one-shot, INSERT-only import of the lead lists for production,
   using only the columns from caller migrations 0001-0003 (no new migration needed).

   Usage (from gleyde-security/):
     node scripts/build-leads-sql.mjs <combined.csv | tab-downloads...> [--out leads-import.sql]

   The same rules as the admin import (lib/caller/import.js, planImport) decide what is loaded.
   Output (all git-ignored, they hold business contact data):
     leads-import.sql    INSERTs for the callable leads
     leads-flagged.csv   rows NOT loaded because they are flagged (large firms, held for review)
     leads-dropped.csv   rows NOT loaded, with the reason

   Safety of the SQL file:
     - the first statement is a read-only check that stops the whole run unless Pierce and Mateo
       are each exactly one active caller
     - every INSERT is "INSERT ... SELECT ... WHERE NOT EXISTS": a phone already in leads (live or
       archived) or on the do-not-call list is skipped, so running it twice adds nothing
     - no UPDATE, DELETE or DDL anywhere

   How the existing (0001-0003) dashboard shows these leads:
     - outcome 'no_answer' (the schema requires an outcome; there is no "new"); next_step and notes
       say "New lead (not called yet)"
     - next_step (shown on the queue card): city + miles, niche and list
     - notes: list, niche, city + miles, address, email, "no website", and "What I saw on the site"
     - priority 2 with a website, 3 without (ranked lower)
     - created_at is the same for every row (the import stamp, used to count them afterwards);
       updated_at orders each caller's leads so the queue serves the nearest first: it ranks the
       500 most recently updated leads and breaks ties oldest-first. */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { planImport, LISTS } from "../lib/caller/import.js";
import { rowsFromFile } from "../public/caller/js/csv-read.js";

const CALLERS = [{ id: "mateo", name: "Mateo" }, { id: "pierce", name: "Pierce" }]; // same order as the admin preview
const QUEUE_WINDOW = 500; // lib/caller/accounts.js queue(): LIMIT 500 by updated_at DESC
const LIST_ORDER = Object.keys(LISTS);

const args = process.argv.slice(2);
let out = "leads-import.sql";
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out") out = args[++i];
  else files.push(args[i]);
}
if (!files.length) {
  console.error("Usage: node scripts/build-leads-sql.mjs <csv files...> [--out leads-import.sql]");
  process.exit(1);
}

const rows = [];
for (const f of files) {
  const r = rowsFromFile(basename(f), readFileSync(f, "utf8"));
  if (r.error) throw new Error(r.error);
  rows.push(...r.rows);
}
const plan = planImport(rows, { callers: CALLERS });

const q = (v) => (v === null || v === undefined ? "NULL" : `'${String(v).replace(/\0/g, "").replace(/'/g, "''")}'`);
const callerId = (id) => `(SELECT id FROM callers WHERE active = 1 AND lower(first_name) = ${q(id)})`;

const STAMP = Date.now();
const callable = plan.leads.filter((l) => !l.fit);
const stmts = [];
for (const c of CALLERS) {
  const mine = callable.filter((l) => l.caller_id === c.id)
    .sort((a, b) => Number(!a.website) - Number(!b.website) || a.distance_mi - b.distance_mi
      || LIST_ORDER.indexOf(a.list_name) - LIST_ORDER.indexOf(b.list_name) || a.line - b.line);
  const n = mine.length;
  mine.forEach((l, i) => {
    // Best 500 get the newest times (inside the queue window), ascending in the wanted order.
    const rank = i < QUEUE_WINDOW ? Math.max(0, n - QUEUE_WINDOW) + i : n - 1 - i;
    const updated = STAMP - (n - rank) * 1000;
    const where = `${l.city} (${l.distance_mi} mi)`;
    const nextStep = `New lead (not called yet) · ${where} · ${l.niche ? `${l.niche}, ` : ""}${LISTS[l.list_name]} list`.slice(0, 200);
    const notes = [
      `New lead from the ${LISTS[l.list_name]} list${l.niche ? ` · ${l.niche}` : ""} · ${where}`,
      l.address ? `Address: ${l.address}` : null,
      l.email ? `Email: ${l.email}` : null,
      l.website ? null : "No website: nothing to check before the call.",
      l.site_note ? `What I saw on the site: ${l.site_note}` : null,
    ].filter(Boolean).join("\n").slice(0, 2000);
    stmts.push(
      "INSERT INTO leads (caller_id, business, contact_name, phone, website, industry, outcome, notes, next_step, priority, state, created_at, updated_at)\n"
      + `SELECT ${callerId(c.id)}, ${q(l.business)}, ${q(l.contact_name)}, ${q(l.phone)}, ${q(l.website)}, ${q(l.industry)}, 'no_answer', ${q(notes)}, ${q(nextStep)}, ${l.priority}, ${q(l.state)}, ${STAMP}, ${updated}\n`
      + `WHERE NOT EXISTS (SELECT 1 FROM leads WHERE phone = ${q(l.phone)}) AND NOT EXISTS (SELECT 1 FROM dnc WHERE phone = ${q(l.phone)});`,
    );
  });
}

const c = plan.counts;
const header = `-- Gleyde caller dashboard: lead import (${c.callable} leads). Generated ${new Date(STAMP).toISOString()}.
-- CONTAINS BUSINESS CONTACT DATA. Keep it out of git; delete it when done.
-- Run once:  npx wrangler d1 execute gleyde-caller --remote --file=leads-import.sql
-- INSERT only. Skips any phone already in leads (live or archived) or on the do-not-call list.
-- Import stamp (created_at of every row): ${STAMP}

-- Preflight (read-only): stops here, before any insert, unless Pierce and Mateo are each exactly one active caller.
SELECT CASE WHEN (SELECT COUNT(*) FROM callers WHERE active = 1 AND lower(first_name) = 'pierce') = 1
             AND (SELECT COUNT(*) FROM callers WHERE active = 1 AND lower(first_name) = 'mateo') = 1
       THEN 'ok' ELSE json('STOP: Pierce and Mateo must each be exactly one active caller') END AS preflight;
`;
writeFileSync(out, `${header}\n${stmts.join("\n")}\n`);

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = (cols, data) => "﻿" + [cols.map((x) => csvCell(x[0])).join(","), ...data.map((r) => cols.map((x) => csvCell(r[x[1]])).join(","))].join("\r\n") + "\r\n";
writeFileSync("leads-flagged.csv", csv([["Business", "business"], ["List", "list"], ["City", "city"], ["Phone", "phone"], ["Why", "fit_reason"]],
  plan.leads.filter((l) => l.fit).map((l) => ({ ...l, list: LISTS[l.list_name], phone: l.phone }))));
writeFileSync("leads-dropped.csv", csv([["Sheet row", "line"], ["Business", "business"], ["List", "list"], ["City", "city"], ["Reason", "label"], ["Kept instead", "keptBusiness"]],
  plan.dropped.map((d) => ({ ...d, list: LISTS[d.list] || "" }))));

console.log(JSON.stringify({ stamp: STAMP, statements: stmts.length, counts: c, cities: plan.cities.map((x) => `${x.city} ${x.miles}mi -> ${x.caller} (${x.callable})`) }, null, 1));
