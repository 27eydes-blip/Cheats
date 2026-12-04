/* Contact form delivery: every way sending can fail gives the visitor a friendly message and the
   owner ONE useful log line (which step, likely fix), with no secrets or message text in it. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { SEND_FAILED_MESSAGE, _resetRateLimitMemory, onRequestPost } from "../functions/api/contact.js";
import { emailConfigProblems, explainResend, redact, senderAddress } from "../lib/email.js";

// Fake values, built from pieces so the repo's secret scanner never sees a key-shaped literal.
const KEY = "re_" + "FakeTestKey" + "_" + "0000000000";
const TS_SECRET = "0x4" + "AAAAAAA-fake-turnstile-secret";
const VISITOR = { name: "Jane Doe", email: "jane.private@example.com", message: "My confidential message text here." };

function kv() {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) };
}
const env = (over = {}) => ({
  TURNSTILE_SECRET_KEY: TS_SECRET, RESEND_API_KEY: KEY,
  CONTACT_TO_EMAIL: "owner@gleyde.com", CONTACT_FROM_EMAIL: "Gleyde <hello@gleyde.com>",
  RATE_LIMIT_KV: kv(), RATE_LIMIT_SALT: "salt", ...over,
});
const body = () => ({ ...VISITOR, website: "", consent: true, company_fax: "", started_at: String(Date.now() - 10_000), "cf-turnstile-response": "tok" });
const req = (accept = "application/json") => new Request("https://gleyde.com/api/contact", {
  method: "POST", body: JSON.stringify(body()),
  headers: { "Content-Type": "application/json", Accept: accept, Origin: "https://gleyde.com", "CF-Connecting-IP": "203.0.113.50" },
});

let logs;
const orig = { error: console.error, warn: console.warn, fetch: globalThis.fetch };
beforeEach(() => {
  _resetRateLimitMemory();
  logs = [];
  console.error = (...a) => logs.push(a.join(" "));
  console.warn = (...a) => logs.push(a.join(" "));
});
afterEach(() => Object.assign(console, { error: orig.error, warn: orig.warn }) && (globalThis.fetch = orig.fetch));

function internet({ turnstile = { success: true, action: "contact", hostname: "gleyde.com" }, resend = { status: 200, body: '{"id":"x"}' } } = {}) {
  globalThis.fetch = async (url) => {
    if (String(url).includes("turnstile")) return Response.json(turnstile);
    if (resend === "throw") throw new TypeError("network down");
    return new Response(resend.body, { status: resend.status });
  };
}

function assertSafeLogs() {
  const all = logs.join("\n");
  for (const secret of [KEY, TS_SECRET, VISITOR.email, VISITOR.message, "owner@gleyde.com", "hello@gleyde.com"]) {
    assert.ok(!all.includes(secret), `log leaked ${secret}`);
  }
}
const parsed = () => logs.map((l) => JSON.parse(l));

async function post(e) {
  const res = await onRequestPost({ request: req(), env: e });
  return { res, data: await res.json() };
}

test("success: no failure logged", async () => {
  internet();
  const { res, data } = await post(env());
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(logs.length, 0);
});

for (const [name, over, expectProblem] of [
  ["RESEND_API_KEY missing", { RESEND_API_KEY: "" }, /RESEND_API_KEY is not set/],
  ["RESEND_API_KEY not a Resend key", { RESEND_API_KEY: "sk-wrong-kind-of-key" }, /doesn't look like a Resend key/],
  ["CONTACT_FROM_EMAIL missing", { CONTACT_FROM_EMAIL: "" }, /CONTACT_FROM_EMAIL is not set/],
  ["CONTACT_FROM_EMAIL malformed", { CONTACT_FROM_EMAIL: "Gleyde hello at gleyde.com" }, /CONTACT_FROM_EMAIL is not a valid sender/],
  ["CONTACT_TO_EMAIL missing", { CONTACT_TO_EMAIL: " , " }, /CONTACT_TO_EMAIL is not set/],
  ["CONTACT_TO_EMAIL malformed", { CONTACT_TO_EMAIL: "owner@gleyde.com, not-an-email" }, /CONTACT_TO_EMAIL has an invalid address/],
]) {
  test(`config: ${name} -> 502, friendly message, log names the setting`, async () => {
    internet();
    const { res, data } = await post(env(over));
    assert.equal(res.status, 502);
    assert.equal(data.error, SEND_FAILED_MESSAGE);
    const [line] = parsed();
    assert.equal(line.event, "email_send_failed");
    assert.equal(line.where, "contact");
    assert.equal(line.reason, "config");
    assert.match(line.problems.join(" "), expectProblem);
    assertSafeLogs();
  });
}

for (const [status, bodyText, hint] of [
  [401, '{"statusCode":401,"name":"validation_error","message":"API key is invalid"}', /RESEND_API_KEY is wrong/],
  [403, '{"statusCode":403,"name":"validation_error","message":"The gleyde.com domain is not verified. Please, add and verify your domain on https://resend.com/domains"}', /isn't verified in Resend/],
  [403, '{"name":"validation_error","message":"You can only send testing emails to your own email address (owner@gleyde.com)."}', /onboarding@resend.dev/],
  [422, '{"name":"validation_error","message":"Invalid `from` field. The email address needs to follow the `email@example.com` or `Name <email@example.com>` format."}', /CONTACT_FROM_EMAIL/],
  [429, '{"name":"rate_limit_exceeded","message":"Too many requests"}', /rate limit/],
  [500, "upstream error", /temporary/],
]) {
  test(`Resend ${status} -> 502, friendly message, log has the cause and fix`, async () => {
    internet({ resend: { status, body: bodyText } });
    const { res, data } = await post(env());
    assert.equal(res.status, 502);
    assert.equal(data.error, SEND_FAILED_MESSAGE);
    const [line] = parsed();
    assert.equal(line.reason, "resend_rejected");
    assert.equal(line.status, status);
    assert.match(line.hint, hint);
    assertSafeLogs();
  });
}

test("network failure reaching Resend -> 502 (not a 500), logged as network", async () => {
  internet({ resend: "throw" });
  const { res, data } = await post(env());
  assert.equal(res.status, 502);
  assert.equal(data.error, SEND_FAILED_MESSAGE);
  assert.equal(parsed()[0].reason, "network");
  assertSafeLogs();
});

for (const [name, turnstile, reason, hint] of [
  ["wrong secret", { success: false, "error-codes": ["invalid-input-secret"] }, "rejected", /TURNSTILE_SECRET_KEY is wrong/],
  ["expired token", { success: false, "error-codes": ["timeout-or-duplicate"] }, "rejected", /expired/],
  ["solved on another hostname", { success: true, action: "contact", hostname: "evil.example" }, "wrong_hostname", /ALLOWED_ORIGINS/],
  ["wrong action", { success: true, action: "chat", hostname: "gleyde.com" }, "wrong_action", null],
]) {
  test(`Turnstile ${name} -> 403 with a reason in the log`, async () => {
    internet({ turnstile });
    const { res } = await post(env());
    assert.equal(res.status, 403);
    const [line] = parsed();
    assert.equal(line.event, "turnstile_failed");
    assert.equal(line.reason, reason);
    if (hint) assert.match(line.hint, hint);
    assertSafeLogs();
  });
}

test("Turnstile secret missing is logged as a config problem", async () => {
  internet();
  const { res } = await post(env({ TURNSTILE_SECRET_KEY: "" }));
  assert.equal(res.status, 403);
  assert.equal(parsed()[0].reason, "config");
});

test("www.gleyde.com is accepted as well as gleyde.com", async () => {
  internet({ turnstile: { success: true, action: "contact", hostname: "www.gleyde.com" } });
  const r = new Request("https://www.gleyde.com/api/contact", {
    method: "POST", body: JSON.stringify(body()),
    headers: { "Content-Type": "application/json", Accept: "application/json", Origin: "https://www.gleyde.com", "CF-Connecting-IP": "203.0.113.51" },
  });
  const res = await onRequestPost({ request: r, env: env() });
  assert.equal(res.status, 200);
});

test("no-JS form post that fails redirects to ?status=error (and the page explains it)", async () => {
  internet({ resend: { status: 403, body: "{}" } });
  const res = await onRequestPost({ request: req("text/html"), env: env() });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/contact?status=error");
});

test("helpers: sender parsing, redaction, Resend explanations", () => {
  assert.equal(senderAddress("Gleyde <Hello@Gleyde.com>"), "hello@gleyde.com");
  assert.equal(senderAddress("hello@gleyde.com"), "hello@gleyde.com");
  assert.equal(senderAddress("Gleyde"), "");
  assert.equal(redact(`key ${KEY} for jane.private@example.com`), "key re_[redacted] for j***@example.com");
  assert.deepEqual(emailConfigProblems(env(), { needTo: true }), []);
  assert.match(explainResend(403, "not json").hint, /verified/);
  assert.equal(explainResend(403, '{"message":"x@y.com"}').resend, "x***@y.com");
});
