#!/usr/bin/env node
/* Calibration runner for the Writing Checker (not part of the web page).
   Loads the exact analysis core from index.html (<script id="checker-core">), runs it on every
   sample in calibration/human and calibration/ai, writes calibration/results.csv and prints a summary.

   Usage: node calibrate.js [--html path/to/index.html] [--out results.csv] [--tune]
     --html  core to test (default ./index.html); pass an older copy to get "before" numbers
     --tune  also print threshold analysis (precision / recall, false positives by name) */
const fs = require("fs"), path = require("path"), vm = require("vm");

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const HTML = path.resolve(__dirname, opt("--html", "index.html"));
const CAL = path.join(__dirname, "calibration");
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
    "WEIGHTS", "CONFIG"];
  // typeof guards let this load older cores that lack some names (e.g. CONFIG)
  return vm.runInContext(`${m[1]}\n;({${names.map(n => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(",")}})`, ctx);
}
const C = loadCore(HTML);

// ---------- run every sample
const samples = [];
for (const label of ["human", "ai"]) {
  for (const file of fs.readdirSync(path.join(CAL, label)).filter(f => f.endsWith(".txt")).sort()) {
    const text = fs.readFileSync(path.join(CAL, label, file), "utf8");
    const allCats = new Set(Object.keys(C.CATEGORIES));
    const hits = C.findHits(text, allCats);
    const f = C.features(text);
    const lens = C.sentences(text).map(C.wordCount ?? (s => s.split(/\s+/).length));
    const words = C.wordsOf(text).map(w => w.toLowerCase());
    const names = C.properNames(text);
    const paraRatios = C.paragraphs(text).map(p => C.concreteRatio(p.text, names));
    const byCat = Object.fromEntries(Object.keys(C.CATEGORIES).map(k => [k, 0]));
    const byRule = {};
    hits.forEach(h => { byCat[h.cat]++; byRule[h.rule.id] = (byRule[h.rule.id] || 0) + 1; });
    samples.push({
      file, label, text, hits, byRule, paraRatios,
      words: f.words,
      density: C.density(hits, f.words),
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
const COLS = ["file", "label", "words", "density", ...Object.keys(C.CATEGORIES).map(k => "flags_" + k),
  "avg_sentence_len", "sentence_len_sd", "sentence_len_cv", "sentences", "ttr", "mattr", "grade", "vague_paragraphs"];
const fmt = v => typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : `"${String(v).replace(/"/g, '""')}"`;
fs.writeFileSync(OUT, [COLS.join(","), ...samples.map(s => COLS.map(c => fmt(s[c])).join(","))].join("\n") + "\n");

// ---------- summary: mean, median, 10th and 90th percentile per label
const pct = (arr, q) => { const a = [...arr].sort((x, y) => x - y); if (!a.length) return NaN;
  const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const n = x => (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2)).padStart(7);
const METRICS = ["words", "density", ...Object.keys(C.CATEGORIES).map(k => "flags_" + k), "avg_sentence_len",
  "sentence_len_sd", "sentence_len_cv", "ttr", "mattr", "grade", "vague_paragraphs"];
console.log(`Core: ${path.relative(process.cwd(), HTML)}   Samples: ${samples.filter(s => s.label === "human").length} human, ${samples.filter(s => s.label === "ai").length} ai`);
console.log(`Wrote ${path.relative(process.cwd(), OUT)}\n`);
console.log("metric".padEnd(18) + ["human", "ai"].map(l => `| ${l.padEnd(5)}  mean  median     p10     p90 `).join(""));
for (const m of METRICS) {
  console.log(m.padEnd(18) + ["human", "ai"].map(l => { const v = samples.filter(s => s.label === l).map(s => s[m]);
    return `| ${n(avg(v))} ${n(pct(v, .5))} ${n(pct(v, .1))} ${n(pct(v, .9))} `; }).join(""));
}

module.exports = { samples, pct, avg, C };
if (TUNE) tune();
function tune() { /* added in step 3 */ }
