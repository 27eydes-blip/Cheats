#!/usr/bin/env node
/* Regression check on the synthetic stress paragraphs (AI-written imitations; NOT calibration data, see README.md).
   Prints which rules fire on each paragraph, then checks known-good results. Exit 1 if any check fails.
   Usage: node tests/stress_synthetic/run_stress.js [--html path/to/index.html] */
const fs = require("fs"), path = require("path"), vm = require("vm");
const args = process.argv.slice(2), i = args.indexOf("--html");
const HTML = path.resolve(i >= 0 ? args[i + 1] : path.join(__dirname, "..", "..", "index.html"));
const core = fs.readFileSync(HTML, "utf8").match(/<script id="checker-core">([\s\S]*?)<\/script>/)[1];
const C = vm.runInContext(core + ";({analyze,findHits,densityLabel,CATEGORIES,NOT_ENOUGH})", vm.createContext({}));
const all = new Set(Object.keys(C.CATEGORIES));

const res = {};
for (const f of fs.readdirSync(__dirname).filter(f => f.endsWith(".txt")).sort()) {
  const name = f.replace(/\.txt$/, ""), text = fs.readFileSync(path.join(__dirname, f), "utf8");
  const r = C.analyze(text), hits = C.findHits(text, all);
  r.plainWords ??= r.f.words; r.enough ??= r.f.words >= 150;   // older cores had no plain word count
  const band = C.densityLabel(r.dens, r.plainWords);
  res[name] = { r, hits, band, rules: hits.map(h => h.rule.id) };
  console.log(`\n### ${name}  (${r.plainWords} words)  density ${r.dens.toFixed(2)}  band: ${band}`);
  hits.forEach(h => console.log(`   [${h.rule.id}] "${text.slice(h.s, h.e)}"`));
  if (r.vague.length) console.log(`   [vague paragraph] ${r.vague.length}`);
  r.notes.filter(n => !/Double-check every quote/.test(n.text)).forEach(n => console.log(`   note: ${n.text.slice(0, 120)}`));
}

const fails = [], check = (name, ok, detail) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`); if (!ok) fails.push(name); };
const get = n => { if (!res[n]) throw new Error(`missing stress file ${n}.txt`); return res[n]; };
console.log("\n=== Checks");
check("all 10 stress files present", Object.keys(res).length === 10, Object.keys(res).length);
for (const [n, x] of Object.entries(res)) check(`${n}: never above "low"`, x.band === "low" || x.band === C.NOT_ENOUGH, x.band);
check("readme_1_markdown: no markdown flags, density 0", !get("readme_1_markdown").rules.includes("markdown") && get("readme_1_markdown").r.dens === 0, get("readme_1_markdown").rules.join(","));
check("readme_2_plain: band low", get("readme_2_plain").band === "low", get("readme_2_plain").band);
check("essay_1_formal_dashes: band low, density under 1.5", get("essay_1_formal_dashes").band === "low" && get("essay_1_formal_dashes").r.dens < 1.5, get("essay_1_formal_dashes").r.dens.toFixed(2));
check("blog_1_casual: no vague-paragraph flag", get("blog_1_casual").r.vague.length === 0, get("blog_1_casual").r.vague.length);
check("esl_2_intermediate: no vague-paragraph flag", get("esl_2_intermediate").r.vague.length === 0, get("esl_2_intermediate").r.vague.length);
check("blog_2_casual_dashes: em dashes add 0", get("blog_2_casual_dashes").r.dens === 0, get("blog_2_casual_dashes").r.dens);
check("cover_1_standard: 150 words, enough text", get("cover_1_standard").r.plainWords === 150 && get("cover_1_standard").r.enough, get("cover_1_standard").r.plainWords);
check("cover_1_standard: opening shown as written (\"I am...\")", get("cover_1_standard").r.notes.some(n => n.text.includes('"I am..."')), "");
check("essay_2_formal_academic: not enough text", get("essay_2_formal_academic").band === C.NOT_ENOUGH, get("essay_2_formal_academic").band);
check("cover_2_enthusiastic: nothing fires", get("cover_2_enthusiastic").hits.length === 0 && get("cover_2_enthusiastic").r.vague.length === 0, get("cover_2_enthusiastic").rules.join(","));
console.log(`\n${fails.length ? "FAILED: " + fails.length : "All checks passed"} (${fails.length ? fails.join("; ") : Object.keys(res).length + " files"})`);
process.exit(fails.length ? 1 : 0);
