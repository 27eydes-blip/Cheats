/* Caller dashboard: unit tests for the building blocks (no HTTP). */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { _resetAccessKeyCache, teamDomain, verifyAccessJwt } from "../lib/caller/access.js";
import { checkWrite, csrfToken, overLimit } from "../lib/caller/auth.js";
import { csvCell, toCsv } from "../lib/caller/csv.js";
import { formatPhone, normalizePhone } from "../lib/caller/phone.js";
import { TALKING_POINTS, findingsForCaller } from "../lib/caller/talking-points.js";
import { afterCheckEmail, noAnswerEmail } from "../lib/caller/templates.js";
import { addDays, dayIn, streak, weekStart } from "../lib/caller/time.js";
import { validId, validateCaller, validateLead } from "../lib/caller/validate.js";
import { AUD, SECRET, TEAM, attackerKey, certFetches, installAccessFetch, makeEnv, signJwt } from "./helpers/caller.js";

describe("Phone normalization (US / Canada)", () => {
  for (const input of ["(517) 555-0142", "517-555-0142", "517.555.0142", "5175550142", "+1 517 555 0142", "1-517-555-0142", " 517 555 0142 x23 ", "517-555-0142 ext. 9"]) {
    test(`"${input}" -> +15175550142`, () => assert.equal(normalizePhone(input).phone, "+15175550142"));
  }
  for (const input of ["", "555-0142", "017-555-0142", "517-055-0142", "+44 20 7946 0958", "517-555-01422", "five one seven", "517-555-0142; DROP TABLE leads", "=1+2", null, 5175550142, "1".repeat(41)]) {
    test(`rejects ${JSON.stringify(input)}`, () => assert.ok(normalizePhone(input).error));
  }
  test("display format", () => assert.equal(formatPhone("+15175550142"), "(517) 555-0142"));
});

describe("Lead validation", () => {
  const base = { business: "Smith Realty", phone: "517 555 0142", outcome: "no_answer" };
  test("minimal lead is accepted with defaults", () => {
    const { lead } = validateLead(base);
    assert.equal(lead.phone, "+15175550142");
    assert.equal(lead.priority, 2);
    assert.equal(lead.website, null);
  });
  test("website is reduced to a bare hostname", () => assert.equal(validateLead({ ...base, website: "https://www.Smith.com/about" }).lead.website, "www.smith.com"));
  test("unknown outcome, industry and grade are refused", () => {
    const { errors } = validateLead({ ...base, outcome: "sold", industry: "crypto", grade: "A+" });
    assert.ok(errors.outcome && errors.industry && errors.grade);
  });
  test("non-string fields are refused, not coerced", () => {
    const { errors } = validateLead({ ...base, business: { $gt: "" }, notes: ["x"] });
    assert.ok(errors.business && errors.notes);
  });
  test("over-long fields are refused", () => {
    const { errors } = validateLead({ ...base, business: "x".repeat(121), notes: "y".repeat(2001) });
    assert.ok(errors.business && errors.notes);
  });
  test("impossible dates and times are refused", () => {
    assert.ok(validateLead({ ...base, follow_up_on: "2026-02-30" }).errors.follow_up_on);
    assert.ok(validateLead({ ...base, follow_up_at: "25:00" }).errors.follow_up_at);
  });
  test("control and bidi characters are stripped", () => {
    assert.equal(validateLead({ ...base, business: "Smith‮ Realty\u0000" }).lead.business, "Smith Realty");
  });
  test("notes are redacted with the site's existing redaction code", () => {
    const r = validateLead({ ...base, notes: "Owner said password: Summer2024! and card 4111 1111 1111 1111, key sk-ant-abcdefghijklmnop1234" });
    assert.ok(r.redacted);
    assert.ok(!/Summer2024|4111|sk-ant/.test(r.lead.notes), r.lead.notes);
  });
  test("do not call clears any follow-up", () => {
    const { lead } = validateLead({ ...base, outcome: "do_not_call", follow_up_on: "2026-12-10" });
    assert.equal(lead.follow_up_on, null);
  });
  test("caller validation", () => {
    assert.ok(validateCaller({ email: "x", first_name: "" }).errors.email);
    assert.equal(validateCaller({ email: " Pat@Gleyde.com ", first_name: "Pat" }).caller.email, "pat@gleyde.com");
  });
  test("ids", () => {
    assert.equal(validId("12"), 12);
    for (const bad of ["0", "-1", "1e3", "1;", "", null, "99999999999999999"]) assert.equal(validId(bad), null, String(bad));
  });
});

describe("CSV export is safe from formula injection", () => {
  for (const evil of ["=HYPERLINK(\"http://x\",\"y\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1", "＝1"]) {
    test(`neutralizes ${JSON.stringify(evil)}`, () => {
      const cell = csvCell(evil);
      assert.ok(cell.startsWith("\"'"), cell);
    });
  }
  test("quotes and newlines are escaped inside a quoted cell", () => {
    assert.equal(csvCell('say "hi"\nthere'), '"say ""hi""\nthere"');
  });
  test("ordinary text is untouched", () => assert.equal(csvCell("Smith Realty"), '"Smith Realty"'));
  test("whole file", () => {
    const csv = toCsv([{ key: "a", label: "A" }], [{ a: "=1" }, { a: null }]);
    assert.equal(csv, '﻿"A"\r\n"\'=1"\r\n""\r\n');
  });
});

describe("Team days and streaks", () => {
  test("day in the team's zone", () => {
    // 03:30 UTC on Dec 3 is still Dec 2 in New York.
    assert.equal(dayIn("America/New_York", Date.UTC(2026, 11, 3, 3, 30)), "2026-12-02");
  });
  test("week starts Monday", () => {
    assert.equal(weekStart("2026-12-03"), "2026-11-30"); // Thursday -> Monday
    assert.equal(weekStart("2026-12-06"), "2026-11-30"); // Sunday -> Monday
  });
  test("streak counts back through weekends", () => {
    // Mon 30 Nov, Fri 27, Thu 26 (weekend 28-29 skipped)
    assert.equal(streak(["2026-11-30", "2026-11-27", "2026-11-26"], "2026-11-30"), 3);
    assert.equal(streak(["2026-11-30", "2026-11-26"], "2026-11-30"), 1); // Friday missed
    assert.equal(streak(["2026-12-02"], "2026-12-03"), 1); // yesterday still counts
    assert.equal(streak([], "2026-12-03"), 0);
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  });
});

describe("Talking points and email drafts", () => {
  test("only real findings are turned into talking points", () => {
    const f = findingsForCaller([{ id: "dmarc", title: "DMARC", why: "x", impact: "high" }, { id: "made-up", title: "Something", why: "y" }]);
    assert.equal(f.length, 2);
    assert.equal(f[0].say, TALKING_POINTS.dmarc.say);
    assert.match(f[1].say, /flagged/); // generic, not invented
    assert.deepEqual(findingsForCaller(undefined), []);
  });
  test("after-check email names the contact and the real top findings", () => {
    const findings = findingsForCaller([{ id: "spf", title: "SPF (email sender list)" }]);
    const e = afterCheckEmail({ contactName: "Jane Smith", business: "Smith Realty", domain: "smith.com", grade: "C", findings, callerName: "Pat" });
    assert.match(e.body, /^Hi Jane,/);
    assert.match(e.body, /grade of C/);
    assert.match(e.body, /SPF \(email sender list\)/);
    assert.match(e.body, /doesn't mean anything has gone wrong/);
    assert.match(e.subject, /smith\.com/);
  });
  test("no-answer email offers an opt-out", () => {
    const e = noAnswerEmail({ contactName: "", business: "Smith Realty", callerName: "Pat" });
    assert.match(e.body, /^Hi there,/);
    assert.match(e.body, /no thanks/i);
  });
});

describe("Cloudflare Access JWT verification", () => {
  const env = { CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD };
  beforeEach(() => {
    _resetAccessKeyCache();
    installAccessFetch(null);
  });

  test("a valid token is accepted and the email is read from it", async () => {
    const r = await verifyAccessJwt(await signJwt({ email: "Pat@Gleyde.test" }), env);
    assert.equal(r.ok, true);
    assert.equal(r.email, "pat@gleyde.test");
  });
  test("signing keys are cached", async () => {
    await verifyAccessJwt(await signJwt(), env);
    await verifyAccessJwt(await signJwt(), env);
    assert.equal(certFetches, 1);
  });
  const cases = {
    expired: async () => signJwt({ exp: Math.floor(Date.now() / 1000) - 3600 }),
    "wrong-audience": async () => signJwt({ aud: ["someone-elses-app"] }),
    "wrong-issuer": async () => signJwt({ iss: "https://evil.cloudflareaccess.com" }),
    "not-yet-valid": async () => signJwt({ nbf: Math.floor(Date.now() / 1000) + 3600 }),
    "no-email": async () => signJwt({ email: "" }),
    "bad-signature": async () => signJwt({}, { key: attackerKey.privateKey }),
    "unknown-key": async () => signJwt({}, { header: { kid: "kid-2" } }),
    "bad-alg": async () => signJwt({}, { header: { alg: "HS256" } }),
  };
  for (const [reason, make] of Object.entries(cases)) {
    test(`refused: ${reason}`, async () => {
      const r = await verifyAccessJwt(await make(), env);
      assert.equal(r.ok, false);
      assert.equal(r.reason, reason);
    });
  }
  test("refused: missing token", async () => assert.equal((await verifyAccessJwt(null, env)).reason, "missing"));
  test("refused: alg none / unsigned", async () => {
    const t = (await signJwt()).split(".");
    const none = Buffer.from(JSON.stringify({ alg: "none", kid: "kid-1" })).toString("base64url");
    assert.equal((await verifyAccessJwt(`${none}.${t[1]}.`, env)).ok, false);
  });
  test("refused: claims edited after signing (email swapped to the admin)", async () => {
    const [h, p, s] = (await signJwt({ email: "caller@gleyde.test" })).split(".");
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    claims.email = "sammy@gleyde.test";
    const r = await verifyAccessJwt(`${h}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${s}`, env);
    assert.equal(r.reason, "bad-signature");
  });
  test("refused: garbage", async () => {
    for (const t of ["x", "a.b.c", "....", "eyJ.eyJ.eyJ", "a".repeat(9000)]) assert.equal((await verifyAccessJwt(t, env)).ok, false, t);
  });
  test("fails closed when Access isn't configured", async () => {
    assert.equal((await verifyAccessJwt(await signJwt(), {})).reason, "not-configured");
    assert.equal((await verifyAccessJwt(await signJwt(), { ...env, CF_ACCESS_AUD: "" })).reason, "not-configured");
  });
  test("fails closed when the certs can't be fetched", async () => {
    globalThis.fetch = async () => new Response("down", { status: 500 });
    assert.equal((await verifyAccessJwt(await signJwt(), env)).ok, false);
  });
  test("team domain must be a cloudflareaccess.com host", () => {
    assert.equal(teamDomain("https://gleyde.cloudflareaccess.com/"), "gleyde.cloudflareaccess.com");
    for (const bad of ["evil.com", "gleyde.cloudflareaccess.com.evil.com", "https://evil.com/x.cloudflareaccess.com", ""]) assert.equal(teamDomain(bad), null, bad);
  });
});

describe("CSRF tokens", () => {
  const env = { CALLER_CSRF_SECRET: SECRET };
  const user = { email: "pat@gleyde.test" };
  const req = (headers) => new Request("https://gleyde.test/api/caller/leads", { method: "POST", headers });
  test("valid token from the same origin passes", async () => {
    assert.equal(await checkWrite(req({ Origin: "https://gleyde.test", "X-CSRF-Token": await csrfToken(env, user.email) }), env, user), null);
  });
  test("yesterday's window still passes; older does not", async () => {
    const now = Date.now();
    const prev = await csrfToken(env, user.email, now - 12 * 3600_000);
    const old = await csrfToken(env, user.email, now - 36 * 3600_000);
    assert.equal(await checkWrite(req({ Origin: "https://gleyde.test", "X-CSRF-Token": prev }), env, user, now), null);
    assert.equal((await checkWrite(req({ Origin: "https://gleyde.test", "X-CSRF-Token": old }), env, user, now)).status, 403);
  });
  test("another user's token is refused", async () => {
    const t = await csrfToken(env, "other@gleyde.test");
    assert.equal((await checkWrite(req({ Origin: "https://gleyde.test", "X-CSRF-Token": t }), env, user)).status, 403);
  });
  test("no secret configured -> writes are switched off (fail closed)", async () => {
    assert.equal((await checkWrite(req({ Origin: "https://gleyde.test", "X-CSRF-Token": "x" }), { CALLER_CSRF_SECRET: "short" }, user)).status, 503);
    assert.equal(await csrfToken({}, "a@b.c"), null);
  });
});

describe("D1 rate limit counter", () => {
  test("counts exactly and resets per window", async () => {
    const db = makeEnv().CALLER_DB;
    const t = Date.UTC(2026, 0, 1, 12, 0, 0);
    for (let i = 0; i < 3; i++) assert.equal(await overLimit(db, "k", 3, 60, t), false);
    assert.equal(await overLimit(db, "k", 3, 60, t), true);
    assert.equal(await overLimit(db, "other", 3, 60, t), false);
    assert.equal(await overLimit(db, "k", 3, 60, t + 61_000), false);
  });
});
