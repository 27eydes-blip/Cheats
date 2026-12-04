/* Verifies the Cloudflare Access JWT on every caller dashboard request, so the dashboard
   and its API stay protected even if the Access application is misconfigured or a route
   is left out of it. Fails closed: any doubt -> not verified.

   Access sends the token in the Cf-Access-Jwt-Assertion header on requests it let through.
   We check, with WebCrypto only (no dependency):
     - header: alg RS256 and a kid that matches one of the team's published signing keys
     - signature: RSASSA-PKCS1-v1_5 / SHA-256 against that key
     - aud: contains this application's audience tag (CF_ACCESS_AUD)
     - iss: https://<CF_ACCESS_TEAM_DOMAIN>
     - exp / nbf / iat: within a small clock-skew allowance
     - email: present
   Keys come from https://<team domain>/cdn-cgi/access/certs and are cached for 10 minutes. */

const CLOCK_SKEW_SEC = 60;
const KEY_CACHE_MS = 10 * 60 * 1000;
const keyCache = new Map(); // team domain -> { at, keys: Map<kid, CryptoKey> }

export function _resetAccessKeyCache() {
  keyCache.clear();
}

/* "gleyde.cloudflareaccess.com" or "https://gleyde.cloudflareaccess.com/" -> "gleyde.cloudflareaccess.com".
   Only *.cloudflareaccess.com is accepted, so a bad setting can't point key fetching elsewhere. */
export function teamDomain(value) {
  const host = String(value || "").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/+$/, "");
  return /^[a-z0-9-]{1,63}\.cloudflareaccess\.com$/.test(host) ? host : null;
}

function b64urlBytes(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad base64url");
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function signingKeys(team, { force = false } = {}) {
  const hit = keyCache.get(team);
  if (hit && !force && Date.now() - hit.at < KEY_CACHE_MS) return hit.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Access certs HTTP ${res.status}`);
  const body = await res.json();
  const keys = new Map();
  for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
    if (jwk?.kty !== "RSA" || typeof jwk.kid !== "string") continue;
    const key = await crypto.subtle.importKey(
      "jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
    );
    keys.set(jwk.kid, key);
  }
  keyCache.set(team, { at: Date.now(), keys });
  return keys;
}

/* Returns { ok: true, email, claims } or { ok: false, reason }. Never throws. */
export async function verifyAccessJwt(token, env, now = Date.now()) {
  try {
    const team = teamDomain(env.CF_ACCESS_TEAM_DOMAIN);
    const aud = String(env.CF_ACCESS_AUD || "").trim();
    if (!team || !aud) return { ok: false, reason: "not-configured" };
    if (typeof token !== "string" || token.length > 8192) return { ok: false, reason: "missing" };
    const parts = token.split(".");
    if (parts.length !== 3) return { ok: false, reason: "malformed" };

    const header = b64urlJson(parts[0]);
    if (header?.alg !== "RS256" || typeof header.kid !== "string") return { ok: false, reason: "bad-alg" };

    let keys = await signingKeys(team);
    if (!keys.has(header.kid)) keys = await signingKeys(team, { force: true }); // key rotation
    const key = keys.get(header.kid);
    if (!key) return { ok: false, reason: "unknown-key" };

    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), signed);
    if (!valid) return { ok: false, reason: "bad-signature" };

    const claims = b64urlJson(parts[1]);
    const nowSec = Math.floor(now / 1000);
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.includes(aud)) return { ok: false, reason: "wrong-audience" };
    if (claims.iss !== `https://${team}`) return { ok: false, reason: "wrong-issuer" };
    if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SEC < nowSec) return { ok: false, reason: "expired" };
    if (typeof claims.nbf === "number" && claims.nbf - CLOCK_SKEW_SEC > nowSec) return { ok: false, reason: "not-yet-valid" };
    if (typeof claims.iat === "number" && claims.iat - CLOCK_SKEW_SEC > nowSec) return { ok: false, reason: "issued-in-future" };
    const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !email.includes("@")) return { ok: false, reason: "no-email" };
    return { ok: true, email, claims };
  } catch (err) {
    console.error("Access JWT verification error", err?.message || err);
    return { ok: false, reason: "error" };
  }
}
