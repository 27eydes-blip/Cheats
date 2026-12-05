/* Live status for the Lobby, Deploy floor and "What changed" feed, read SERVER-SIDE only.
   Tokens (COMMAND_GITHUB_TOKEN, COMMAND_CF_API_TOKEN) are used here and never sent to the
   browser; responses carry only the facts shown on screen. Every call has a short timeout and
   a small per-isolate cache, and a failure is reported as "unavailable", never thrown. */

const CACHE_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 6000;
const cache = new Map();

export function _resetStatusCache() {
  cache.clear();
}

export const DEFAULT_REPO = "27eydes-blip/Cheats";
export const DEFAULT_SITE = "https://gleyde.com/";
export const DEFAULT_BRANCHES = ["overnight/combined", "claude/caller-dashboard-d1aujd", "claude/gleyde-cybersecurity-site-cv4rjj"];
export const CF_PROJECT = "gleyde-security";
const UA = "gleyde-command-center";

const repoOf = (env) => (/^[\w.-]+\/[\w.-]+$/.test(String(env.COMMAND_GITHUB_REPO || "")) ? env.COMMAND_GITHUB_REPO : DEFAULT_REPO);
const siteOf = (env) => {
  try {
    const u = new URL(String(env.COMMAND_SITE_URL || DEFAULT_SITE));
    return u.protocol === "https:" ? u.href : DEFAULT_SITE;
  } catch {
    return DEFAULT_SITE;
  }
};
const branchOk = (b) => /^[\w./-]{1,100}$/.test(b) && !b.includes("..");

async function cached(key, fn, now = Date.now()) {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: now, value });
  return value;
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const gh = (env) => (env.COMMAND_GITHUB_TOKEN ? { Authorization: `Bearer ${env.COMMAND_GITHUB_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28" } : { "X-GitHub-Api-Version": "2022-11-28" });
const firstLine = (s) => String(s || "").split(/\r?\n/)[0].slice(0, 140);

/* Is the public site up? A plain GET of the home page, like a visitor. */
export function siteStatus(env) {
  const url = siteOf(env);
  return cached(`site:${url}`, async () => {
    const t0 = Date.now();
    try {
      const res = await fetch(url, { method: "GET", redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      await res.body?.cancel?.();
      const ms = Date.now() - t0;
      return { ok: res.status >= 200 && res.status < 400, status: res.status, ms, url, checkedAt: Date.now() };
    } catch (err) {
      return { ok: false, status: 0, ms: Date.now() - t0, url, error: err?.name === "TimeoutError" ? "timeout" : "unreachable", checkedAt: Date.now() };
    }
  });
}

/* Live deployment from Cloudflare Pages (needs COMMAND_CF_API_TOKEN with Pages: Read). */
export function deployments(env) {
  const account = String(env.COMMAND_CF_ACCOUNT_ID || "");
  if (!env.COMMAND_CF_API_TOKEN || !/^[a-f0-9]{32}$/.test(account)) return Promise.resolve({ connected: false });
  return cached(`cf:${account}`, async () => {
    try {
      const body = await getJson(
        `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${CF_PROJECT}/deployments?per_page=10`,
        { Authorization: `Bearer ${env.COMMAND_CF_API_TOKEN}` },
      );
      const list = (Array.isArray(body?.result) ? body.result : []).map((d) => {
        const m = d?.deployment_trigger?.metadata || {};
        return {
          at: d.created_on, environment: d.environment, branch: m.branch || null,
          commit: String(m.commit_hash || "").slice(0, 7), message: firstLine(m.commit_message),
          status: d?.latest_stage?.status || null, dirty: Boolean(m.commit_dirty),
        };
      });
      return { connected: true, live: list.find((d) => d.environment === "production" && d.status === "success") || null, recent: list };
    } catch (err) {
      console.error("Command: Cloudflare status unavailable", err?.message || err);
      return { connected: true, error: "unavailable" };
    }
  });
}

/* Recent commits on the tracked branches, and the latest CI runs of the site's workflow. */
export function github(env) {
  const repo = repoOf(env);
  const branches = String(env.COMMAND_GITHUB_BRANCHES || "").split(",").map((s) => s.trim()).filter(branchOk);
  const tracked = branches.length ? branches.slice(0, 6) : DEFAULT_BRANCHES;
  return cached(`gh:${repo}:${tracked.join(",")}`, async () => {
    const out = { repo, token: Boolean(env.COMMAND_GITHUB_TOKEN), commits: [], ci: null, branches: [] };
    try {
      const runs = await getJson(`https://api.github.com/repos/${repo}/actions/workflows/gleyde-security.yml/runs?per_page=5`, gh(env));
      out.ci = (runs?.workflow_runs || []).map((r) => ({
        at: r.created_at, branch: r.head_branch, commit: String(r.head_sha || "").slice(0, 7),
        status: r.status, conclusion: r.conclusion, event: r.event, url: typeof r.html_url === "string" && r.html_url.startsWith("https://github.com/") ? r.html_url : null,
      }));
    } catch (err) {
      out.ciError = "unavailable";
    }
    for (const branch of tracked) {
      try {
        const list = await getJson(`https://api.github.com/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=8&path=gleyde-security`, gh(env));
        const commits = (Array.isArray(list) ? list : []).map((c) => ({
          sha: String(c.sha || "").slice(0, 7), at: c?.commit?.author?.date || null, author: String(c?.commit?.author?.name || "").slice(0, 60),
          message: firstLine(c?.commit?.message), branch,
        }));
        out.branches.push({ branch, head: commits[0]?.sha || null, at: commits[0]?.at || null });
        out.commits.push(...commits);
      } catch {
        out.branches.push({ branch, head: null, error: "unavailable" });
      }
    }
    const seen = new Set();
    out.commits = out.commits.filter((c) => (seen.has(c.sha) ? false : seen.add(c.sha))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 25);
    return out;
  });
}
