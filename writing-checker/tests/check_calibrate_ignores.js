#!/usr/bin/env node
/* Proves calibrate.js never reads the synthetic stress tests (tests/stress_synthetic/).
   1. The real calibration/results.csv names none of the stress files.
   2. Running calibrate.js ON the stress folder is refused (exit 2).
   3. A copy of the stress folder placed inside a calibration folder is skipped and reported as ignored.
   Usage: node tests/check_calibrate_ignores.js   (exit 1 on failure; writes only to a temporary folder) */
const fs = require("fs"), path = require("path"), os = require("os"), { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), CAL_JS = path.join(ROOT, "calibrate.js"), STRESS = path.join(__dirname, "stress_synthetic");
const stressFiles = fs.readdirSync(STRESS).filter(f => f.endsWith(".txt"));
let failed = 0; const check = (name, ok, d = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + d}`); if (!ok) failed++; };

const csv = fs.readFileSync(path.join(ROOT, "calibration", "results.csv"), "utf8");
check("results.csv names none of the stress files", stressFiles.length === 10 && !stressFiles.some(f => csv.includes(f)));

const refused = spawnSync(process.execPath, [CAL_JS, "--cal", STRESS, "--out", path.join(os.tmpdir(), "wc-should-not-exist.csv")], { encoding: "utf8" });
check("calibrate.js refuses to run on tests/stress_synthetic", refused.status === 2 && /Refusing/.test(refused.stderr), `exit ${refused.status}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wc-cal-"));
try {
  fs.mkdirSync(path.join(tmp, "human")); fs.mkdirSync(path.join(tmp, "stress_synthetic"));
  fs.copyFileSync(path.join(ROOT, "calibration", "human", "memoir_franklin_autobiography.txt"), path.join(tmp, "human", "memoir_franklin_autobiography.txt"));
  stressFiles.forEach(f => fs.copyFileSync(path.join(STRESS, f), path.join(tmp, "stress_synthetic", f)));
  const run = spawnSync(process.execPath, [CAL_JS, "--cal", tmp, "--out", "r.csv"], { encoding: "utf8" });
  const out = fs.readFileSync(path.join(tmp, "r.csv"), "utf8");
  check("a stress_synthetic folder inside the calibration folder is skipped", run.status === 0 && !stressFiles.some(f => out.includes(f)) && out.includes("memoir_franklin_autobiography.txt"), run.stderr);
  check("... and reported as ignored", /Ignored \(not calibration data\): stress_synthetic/.test(run.stdout), run.stdout.slice(0, 200));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} check(s) failed` : "calibrate.js ignores the synthetic stress tests");
process.exit(failed ? 1 : 0);
