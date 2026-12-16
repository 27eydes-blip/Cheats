#!/usr/bin/env node
/* Calibration runner for the Writing Checker (not part of the web page).
   Loads the exact analysis core from index.html (<script id="checker-core">), runs it on every
   sample in the calibration folders, writes calibration/results.csv and prints a summary.

   Groups are found automatically: every sub-folder of calibration/ that contains .txt files.
     human/          public-domain Gutenberg excerpts (1776-1918)
     human_modern/   modern human writing you add (see its README)
     human_esl/      English-learner writing you add (see its README)
     ai/             AI-written samples (Claude Haiku, Sonnet, Opus)
     ai_other/       AI samples from other models: ChatGPT, Gemini, Llama... (see its README)
     ai_edited/      AI text a person then edited (see its README)
   Any group whose name starts with "human" counts as human writing.
   NEVER calibration data: tests/stress_synthetic/ (AI-written imitations of human styles, a regression check
   only). This script refuses to run on it, and skips any folder named "tests" or containing "synthetic".

   Usage: node calibrate.js [--html path/to/index.html] [--cal calibration-folder] [--out results.csv] [--tune]
     --html  core to test (default ./index.html); pass an older copy to get "before" numbers
     --tune  also print threshold analysis (bands, false positives by name, rule rates per group) */
const fs = require("fs"), path = require("path"), vm = require("vm");

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const HTML = path.resolve(__dirname, opt("--html", "index.html"));
const CAL = path.resolve(__dirname, opt("--cal", "calibration"));
const OUT = path.resolve(CAL, opt("--out", "results.csv"));
const TUNE = args.includes("--tune");

// ---------- load the shared core in a sandbox (no DOM, no network)
function loadCore(htmlPath) {
  const html = fs.readFileSync(htmlPath, "utf8");
  const m = html.match(/<script id="checker-core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`No <script id="checker-core"> in ${htmlPath}`);
  const ctx = vm.createContext({ console });
  const names = ["analyze", "findHits", "density", "densityLabel", "features", "sentences", "wordsOf", "wordCount",
    "paragraphs", "properNames", "concreteRatio", "vagueParagraphs", "mean", "stdev", "RULES", "CATEGORIES",
    "WEIGHTS", "CONFIG", "plainWordCount"];
  // typeof guards let this load older cores that lack some names (e.g. CONFIG)
  return vm.runInContext(`${m[1]}\n;({${names.map(n => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(",")}})`, ctx);
}
const C = loadCore(HTML);
const isHuman = g => g.startsWith("human");

// ---------- run every sample
// Synthetic stress tests are AI-written imitations of human writing, not calibration data: never read them.
const IGNORE = name => name === "tests" || /synthetic/i.test(name);
if (path.relative(__dirname, CAL).split(path.sep).some(IGNORE)) {
  console.error(`Refusing to calibrate on ${CAL}: synthetic stress tests are not calibration data (see tests/stress_synthetic/README.md).`);
  process.exit(2);
}
const ALL_DIRS = fs.readdirSync(CAL).filter(d => fs.statSync(path.join(CAL, d)).isDirectory());
const IGNORED = ALL_DIRS.filter(IGNORE);
const DIRS = ALL_DIRS.filter(d => !IGNORE(d));
const EMPTY = DIRS.filter(d => !fs.readdirSync(path.join(CAL, d)).some(f => f.endsWith(".txt")));
const GROUPS = DIRS.filter(d => !EMPTY.includes(d))
  .sort((a, b) => a.startsWith("ai") - b.startsWith("ai") || a.localeCompare(b));   // human groups first, then ai groups
const samples = [];
for (const label of GROUPS) {
  for (const file of fs.readdirSync(path.join(CAL, label)).filter(f => f.endsWith(".txt")).sort()) {
    const text = fs.readFileSync(path.join(CAL, label, file), "utf8");
    const allCats = new Set(Object.keys(C.CATEGORIES));
    const hits = C.findHits(text, allCats);
    const f = C.features(text);
    const lens = C.sentences(text).map(C.wordCount ?? (s => s.split(/\s+/).length));
    const words = C.wordsOf(text).map(w => w.toLowerCase());
    const names = C.properNames(text);
    const paras = C.paragraphs(text).map(p => ({ ...p, ...C.concreteRatio(p.text, names),
      generic: hits.filter(h => h.s >= p.s && h.e <= p.e && ["phrases", "framing", "vocab"].includes(h.cat)).length }));
    const byCat = Object.fromEntries(Object.keys(C.CATEGORIES).map(k => [k, 0]));
    const byRule = {};
    hits.forEach(h => { byCat[h.cat]++; byRule[h.rule.id] = (byRule[h.rule.id] || 0) + 1; });
    const density = C.density(hits, f.words);
    samples.push({
      file, label, text, hits, byRule, paras,
      words: f.words,
      density,
      // the "enough text?" gate uses a plain whitespace count when the core has one (older cores: f.words)
      band: C.densityLabel(density, C.plainWordCount ? C.plainWordCount(text) : f.words),
      ...Object.fromEntries(Object.entries(byCat).map(([k, v]) => ["flags_" + k, v])),
      avg_sentence_len: f.avg,
      sentence_len_sd: C.stdev(lens),
      sentence_len_cv: f.cv,
      sentences: lens.length,
      ttr: new Set(words).size / Math.max(words.length, 1),
      mattr: f.variety,
      grade: f.grade,
      vague_paragraphs: C.vagueParagraphs(text).length,
    });
  }
}

// ---------- results.csv
const COLS = ["file", "label", "words", "density", "band", ...Object.keys(C.CATEGORIES).map(k => "flags_" + k),
  "avg_sentence_len", "sentence_len_sd", "sentence_len_cv", "sentences", "ttr", "mattr", "grade", "vague_paragraphs"];
const fmt = v => typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : `"${String(v).replace(/"/g, '""')}"`;
fs.writeFileSync(OUT, [COLS.join(","), ...samples.map(s => COLS.map(c => fmt(s[c])).join(","))].join("\n") + "\n");

// ---------- helpers
const pct = (arr, q) => { const a = [...arr].sort((x, y) => x - y); if (!a.length) return NaN;
  const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const n = x => (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2)).padStart(7);
const P = (k, total) => total ? `${k}/${total} (${Math.round(k / total * 100)}%)` : "n/a";
const of = g => samples.filter(s => s.label === g);

function summary() {
  const METRICS = ["words", "density", ...Object.keys(C.CATEGORIES).map(k => "flags_" + k), "avg_sentence_len",
    "sentence_len_sd", "sentence_len_cv", "ttr", "mattr", "grade", "vague_paragraphs"];
  console.log(`Core: ${path.relative(process.cwd(), HTML)}   Samples: ${GROUPS.map(g => `${of(g).length} ${g}`).join(", ")}`);
  if (EMPTY.length) console.log(`Empty groups (no .txt yet, see their README.md): ${EMPTY.join(", ")}`);
  if (IGNORED.length) console.log(`Ignored (not calibration data): ${IGNORED.join(", ")}`);
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}\n`);
  console.log("metric".padEnd(18) + GROUPS.map(l => `| ${l.slice(0, 12).padEnd(12)} mean  median     p10     p90 `).join(""));
  for (const m of METRICS)
    console.log(m.padEnd(18) + GROUPS.map(l => { const v = of(l).map(s => s[m]);
      return `| ${"".padEnd(9)}${n(avg(v))} ${n(pct(v, .5))} ${n(pct(v, .1))} ${n(pct(v, .9))} `; }).join(""));
}

function tune() {
  const bands = [...new Set(samples.map(s => s.band))];
  console.log("\n=== Density bands per group");
  for (const g of GROUPS) console.log(`  ${g.padEnd(13)} ` + bands.map(b => `${b}: ${P(of(g).filter(s => s.band === b).length, of(g).length)}`).join("   "));

  console.log("\n=== Vague paragraphs (rate over paragraphs with 35+ words)");
  const variants = [
    ["current core", (p, s) => C.vagueParagraphs(s.text).some(v => v.s === p.s)],
    ["35+ words, ratio < 0.03", p => p.ratio < 0.03],
    ["35+ words, 0 concrete", p => p.concrete === 0],
    ["60+ words, 0 concrete", p => p.total >= 60 && p.concrete === 0],
    ["35+ words, ratio<0.03, 2+ generic hits", p => p.ratio < 0.03 && p.generic >= 2],
  ];
  for (const [name, fn] of variants)
    console.log(`  ${name.padEnd(40)} ` + GROUPS.map(g => { const ps = of(g).flatMap(s => s.paras.filter(p => p.total >= 35).map(p => [p, s]));
      return `${g}: ${P(ps.filter(([p, s]) => fn(p, s)).length, ps.length)}`; }).join("   "));

  console.log("\n=== Rules: share of samples where each rule fires, per group");
  const rules = C.RULES.map(r => r.id);
  console.log("  " + "rule".padEnd(18) + GROUPS.map(g => g.slice(0, 12).padStart(14)).join(""));
  for (const r of rules) {
    const rates = GROUPS.map(g => of(g).filter(s => s.byRule[r]).length / Math.max(of(g).length, 1));
    if (rates.some(x => x > 0)) console.log("  " + r.padEnd(18) + rates.map(x => `${Math.round(x * 100)}%`.padStart(14)).join(""));
  }
  // flag any rule that fires more on modern / ESL samples than on the Gutenberg baseline
  const base = g => r => of(g).filter(s => s.byRule[r]).length / Math.max(of(g).length, 1);
  for (const g of GROUPS.filter(g => isHuman(g) && g !== "human")) {
    const worse = rules.filter(r => of(g).length && base(g)(r) > base("human")(r));
    console.log(worse.length ? `  WARNING: fires more on ${g} than on Gutenberg human/: ${worse.join(", ")}` : `  ${g}: no rule fires more often than on Gutenberg human/`);
  }

  console.log("\n=== Human samples with any highlight (examine each)");
  for (const s of samples.filter(s => isHuman(s.label) && s.hits.length)) {
    console.log(`  ${s.label}/${s.file}  density ${s.density.toFixed(2)} (${s.band})`);
    for (const h of s.hits) console.log(`     [${h.rule.id}] "${s.text.slice(h.s, h.e)}"`);
  }
}

module.exports = { samples, pct, avg, C, GROUPS, IGNORED };
if (require.main === module) { summary(); if (TUNE) tune(); }
