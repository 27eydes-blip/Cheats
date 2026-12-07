/* Runs the browser test suites against LOCAL servers, then stops them. Never touches production.
     node scripts/e2e-all.mjs                 every suite: site + chat + live checks, caller, command
     node scripts/e2e-all.mjs command caller  just those suites
   Servers (LOCAL D1 databases only; the local migrations are applied first):
     :8788 admin view  (dev emails from .dev.vars)        all suites
     :8789 team view   (COMMAND_DEV_EMAIL=team@example.com) Command Center role tests
     :8790 locked      (no dev email, no Access settings)   must refuse everyone
   Seeds one non-admin caller (caller1@example.com) in the LOCAL caller database, which the caller
   dashboard's admin tests need. Needs .dev.vars (copy .dev.vars.example) and Playwright. */
import { spawn, execSync } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";

const SUITES = {
  site: ["tests/e2e/live.e2e.mjs", "tests/e2e/chat.e2e.mjs"],
  caller: ["tests/e2e/caller.e2e.mjs"],
  command: ["tests/e2e/command.e2e.mjs"],
};
const pick = process.argv.slice(2).filter((a) => SUITES[a]);
const files = (pick.length ? pick : Object.keys(SUITES)).flatMap((k) => SUITES[k]);

const run = (cmd) => execSync(cmd, { stdio: "inherit" });
run("npm run command:db --silent");
run("npm run caller:db --silent");
// Start the caller suites from a clean LOCAL database (--local, local-only config): leads left by
// an earlier run become "overdue" the next day and fill the 30-slot queue, hiding the new ones.
execSync(
  "npx wrangler d1 execute gleyde-caller --local -c wrangler.caller-local.toml --command " +
    '"DELETE FROM calls; DELETE FROM checks; DELETE FROM leads; DELETE FROM rate_limits"',
  { stdio: "ignore" },
);
execSync(
  "npx wrangler d1 execute gleyde-caller --local -c wrangler.caller-local.toml --command " +
    `"INSERT OR IGNORE INTO callers (email, first_name, active, created_at) VALUES ('caller1@example.com', 'Casey', 1, strftime('%s','now') * 1000)"`,
  { stdio: "ignore" },
);

mkdirSync(".wrangler", { recursive: true });
const servers = [];
function serve(port, vars) {
  const args = ["wrangler", "pages", "dev", "--port", String(port), "--inspector-port", String(port + 1000), "--d1", "COMMAND_DB=command-local", "--d1", "CALLER_DB=caller-local",
    ...Object.entries(vars).flatMap(([k, v]) => ["--binding", `${k}=${v}`])];
  const log = openSync(`.wrangler/e2e-${port}.log`, "w");
  servers.push(spawn("npx", args, { stdio: ["ignore", log, log], detached: true }));
}

async function up(port) {
  for (let i = 0; i < 90; i++) {
    try {
      await fetch(`http://localhost:${port}/`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`server on ${port} didn't start`);
}
let code = 1;
try {
  // One at a time: on a fresh checkout, servers starting together race to create the same
  // local SQLite files and crash with SQLITE_BUSY.
  serve(8788, {});
  await up(8788);
  serve(8789, { COMMAND_DEV_EMAIL: "team@example.com" });
  await up(8789);
  serve(8790, { COMMAND_DEV_EMAIL: "", CALLER_DEV_EMAIL: "" });
  await up(8790);
  code = await new Promise((resolve) => {
    const t = spawn("node", ["--test", "--test-concurrency=1", ...files], {
      stdio: "inherit",
      env: { ...process.env, BASE_URL: "http://localhost:8788", TEAM_URL: "http://localhost:8789", LOCKED_URL: "http://localhost:8790" },
    });
    t.on("exit", resolve);
  });
} finally {
  for (const p of servers) {
    try {
      process.kill(-p.pid);
    } catch {
      /* already gone */
    }
  }
}
process.exit(code);
