/* Runs the Command Center browser tests against three LOCAL servers, then stops them:
     :8788 admin view   (COMMAND_DEV_EMAIL = admin@example.com, an admin in .dev.vars)
     :8789 team view    (COMMAND_DEV_EMAIL = team@example.com)
     :8790 locked       (no dev email, no Access settings: must refuse everyone)
   Uses LOCAL D1 databases only (applies the migrations locally first). Never touches production.
   Needs .dev.vars (copy .dev.vars.example) and Playwright with Chromium. */
import { spawn, execSync } from "node:child_process";
import { openSync } from "node:fs";

const run = (cmd) => execSync(cmd, { stdio: "inherit" });
run("npm run command:db --silent");
run("npm run caller:db --silent");

const servers = [];
function serve(port, vars) {
  const args = ["wrangler", "pages", "dev", "--port", String(port), "--inspector-port", String(port + 1000), "--d1", "COMMAND_DB=command-local", "--d1", "CALLER_DB=caller-local",
    ...Object.entries(vars).flatMap(([k, v]) => ["--binding", `${k}=${v}`])];
  const log = openSync(`.wrangler/command-e2e-${port}.log`, "w");
  const p = spawn("npx", args, { stdio: ["ignore", log, log], detached: true });
  servers.push(p);
}
serve(8788, {});
serve(8789, { COMMAND_DEV_EMAIL: "team@example.com" });
serve(8790, { COMMAND_DEV_EMAIL: "", CALLER_DEV_EMAIL: "" });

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
  await Promise.all([8788, 8789, 8790].map(up));
  code = await new Promise((resolve) => {
    const t = spawn("node", ["--test", "--test-concurrency=1", "tests/e2e/command.e2e.mjs"], {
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
