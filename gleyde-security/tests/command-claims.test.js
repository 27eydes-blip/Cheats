/* The Command Center must not drift from the code. Runs the same checks as
   scripts/verify-claims.mjs: every recorded claim still matches the repo, the recorded results
   (content/verification.js) are current, and Shield and Sentinel never read as built when they aren't. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { SITE, checkAll } from "../scripts/claims.mjs";
import { SYSTEMS, STATUS_LABEL, STATUS_KIND, CODE_VERIFIED } from "../public/command/js/content/systems.js";
import { RESULTS, VERIFIED_ON } from "../public/command/js/content/verification.js";

const results = await checkAll();

describe("Command Center claims against the code", () => {
  test("every claim on every system page still matches the repo", () => {
    const failed = results.flatMap((r) => r.failed.map((f) => `${r.id}: ${f}`));
    assert.deepEqual(failed, [], "Fix the page or the code, then run: node scripts/verify-claims.mjs --write");
  });

  test("the recorded results shown on the pages are current", () => {
    for (const r of results) {
      const rec = RESULTS[r.id];
      assert.ok(rec, `${r.id} has no recorded result: run node scripts/verify-claims.mjs --write`);
      assert.deepEqual(rec.passed, r.passed, `${r.id}: recorded results are stale: run node scripts/verify-claims.mjs --write`);
      assert.deepEqual(rec.failed, r.failed, `${r.id}: recorded failures are stale`);
    }
    assert.match(VERIFIED_ON, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(CODE_VERIFIED, VERIFIED_ON, "CODE_VERIFIED in systems.js should match the last --write run");
  });

  test("every system has a known status and at least two code checks", () => {
    for (const s of SYSTEMS) {
      assert.ok(STATUS_LABEL[s.status] && STATUS_KIND[s.status], `${s.id}: unknown status ${s.status}`);
      assert.ok((s.evidence || []).length >= 2, `${s.id}: needs at least two evidence checks`);
    }
  });

  test("only systems that run in production are labelled live", () => {
    const live = SYSTEMS.filter((s) => s.status === "live" || s.status === "partial").map((s) => s.id).sort();
    assert.deepEqual(live, ["ai-chat", "contact", "dns", "github", "public-site", "security-check"]);
    for (const id of ["shield"]) assert.equal(SYSTEMS.find((s) => s.id === id).status, "planned");
    for (const id of ["sentinel", "chat-mailer", "command"]) assert.equal(SYSTEMS.find((s) => s.id === id).status, "built");
  });

  test("Shield and Sentinel never describe unbuilt features as running", () => {
    const sentinel = SYSTEMS.find((s) => s.id === "sentinel");
    const shield = SYSTEMS.find((s) => s.id === "shield");
    const told = (s) => [s.what, ...s.how].join(" ");
    // Sentinel's unbuilt features may appear only in its status note and Needs confirming, never in what it does.
    assert.doesNotMatch(told(sentinel), /\b(sends? (email|text|sms)|alerts? by|monthly report|two-factor|2fa|fleet|signed updates|sentinel doctor|uptime|ssl|spf|dkim|dmarc|real[- ]time scan)/i);
    assert.doesNotMatch(told(shield), /\b(monitors|is monitoring|watches|24\/7|alerts you)\b/i);
    // Anywhere in the Command Center content: no present-tense monitoring claims.
    const dir = path.join(SITE, "public/command/js");
    const files = [...readdirSync(path.join(dir, "content")).map((f) => path.join(dir, "content", f)), ...readdirSync(path.join(dir, "pages")).map((f) => path.join(dir, "pages", f))];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      assert.doesNotMatch(text, /\b(Shield|Sentinel) (monitors|is monitoring|watches your|alerts you)/i, path.relative(SITE, f));
    }
  });
});

describe("Security lab scoring table matches the scanner", () => {
  test("every check and its points are exactly what lib/scanner.js and lib/scan/ award", async () => {
    const { LAB } = await import("../public/command/js/content/knowledge.js");
    const code = new Map();
    for (const f of ["lib/scanner.js", ...readdirSync(path.join(SITE, "lib/scan")).map((x) => `lib/scan/${x}`)]) {
      for (const m of readFileSync(path.join(SITE, f), "utf8").matchAll(/check\("([a-z0-9-]+)", "([^"]+)", (\d+)/g)) code.set(m[2], Number(m[3]));
    }
    const shown = LAB.scoring.checks.flatMap(([, rows]) => rows);
    assert.equal(shown.length, code.size, "the Lab table and the scanner have a different number of checks");
    for (const [name, pts] of shown) {
      const base = name.replace(/\s*\(.*\)$/, "");
      const title = [...code.keys()].find((t) => t === base || t.startsWith(`${base} (`));
      assert.ok(title, `Lab lists "${name}" but the scanner has no such check`);
      assert.equal(pts, code.get(title), `${name}: Lab says ${pts} points, the scanner awards ${code.get(title)}`);
    }
  });
});

describe("The team, as the owner set it", () => {
  test("four people: two admins, two callers; Tristan is COO & CFO; nobody else is listed", async () => {
    const { TEAM, checkTeam } = await import("../scripts/claims.mjs");
    assert.deepEqual(TEAM.map((p) => p.name), ["Sammy Eyde", "Tristan Kerr", "Pierce Habayeb", "Mateo Juncaj"]);
    assert.equal(TEAM.find((p) => p.id === "tristan").role, "COO & CFO");
    assert.deepEqual(TEAM.filter((p) => p.access === "admin").map((p) => p.id), ["sammy", "tristan"]);
    const r = await checkTeam();
    assert.deepEqual(r.failed, []);
  });
});
