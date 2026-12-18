// Phase 2: the shareable audit report. One model (buildReport) feeds the HTML page and the PDF,
// so both always say the same thing. Prices come from config.js only.

import { PACKAGES, BRAND, NEW_YEAR_RATE, monthlyNow } from './config.js';
import { grade, topProblems, quickWins, CATEGORIES } from './audit/score.js';
import { escapeHtml as e } from './http.js';

const PHASE = {
  30: ['crawl-https', 'crawl-ai-bots', 'crawl-firewall', 'crawl-sitemap', 'crawl-indexable', 'crawl-mobile', 'schema-valid', 'schema-localbusiness', 'schema-organization',
    'nap-phone', 'nap-schema-match', 'nap-name', 'nap-address', 'nap-google', 'content-title', 'content-answer-first', 'trust-contact'],
  60: ['content-questions', 'schema-faq', 'content-service-pages', 'schema-service', 'content-service-area', 'content-specifics', 'content-depth', 'trust-about', 'trust-team',
    'trust-licenses', 'crawl-speed', 'crawl-pagespeed'],
  90: ['trust-reviews', 'schema-review', 'trust-profiles'],
};
const ALWAYS = {
  30: 'Record a baseline: what ChatGPT, Perplexity, Gemini and Google AI Overviews say today when asked for your service in your city.',
  60: 'Publish the new and rewritten pages, then submit the updated sitemap in Google Search Console.',
  90: 'Repeat the AI answer check, compare with the baseline, and set the next quarter’s priorities.',
};

export function recommendPackage(score) {
  if (score === null || score === undefined) return 'growth';
  if (score >= 75) return 'starter';
  if (score >= 45) return 'growth';
  return 'domination';
}

export function buildReport(row) {
  const r = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result;
  const f = r.findings;
  const open = (ids) => ids.map((id) => f.find((x) => x.id === id)).filter((x) => x && (x.status === 'fail' || x.status === 'warn'));
  const plan = [30, 60, 90].map((d) => ({ days: d, items: [...open(PHASE[d]).map((x) => ({ title: x.title, fix: x.fix, status: x.status })), { title: 'Measure', fix: ALWAYS[d], status: 'info' }] }));
  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const x of f) counts[x.status]++;
  const rec = recommendPackage(r.score);
  return {
    business: r.input.name, city: r.input.city, state: r.input.state, industry: r.input.industry, url: r.finalUrl,
    checkedAt: r.checkedAt, pages: r.pagesChecked, score: r.score, grade: grade(r.score), counts,
    categories: Object.keys(CATEGORIES).map((k) => ({ key: k, ...r.categories[k] })),
    top: topProblems(f, 5), quick: quickWins(f, 5), plan,
    findings: f,
    skipped: f.filter((x) => x.status === 'skip'),
    packages: PACKAGES.map((p) => ({ ...p, recommended: p.id === rec, rate: monthlyNow(p) !== p.monthly ? monthlyNow(p) : null })),
  };
}

const money = (n) => (n === null || n === undefined ? 'Custom quote' : '$' + Number(n).toLocaleString('en-US'));
// p.rate: the New Year rate, while it is on (sign by NEW_YEAR_RATE.endsLabel, kept as long as they stay)
export const priceLine = (p) => `${money(p.monthly)}${p.monthly != null ? '/month' : ''}${p.setup ? ` + ${money(p.setup)} one-time setup` : ''}${p.rate != null ? `. ${NEW_YEAR_RATE.name}: ${money(p.rate)}/month if you sign by ${NEW_YEAR_RATE.endsLabel}, kept as long as you stay` : ''}`;
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
const LABEL = { pass: 'Pass', warn: 'Warning', fail: 'Fail', skip: 'Not run', info: 'Ongoing' };

// opts.sample: the public sample report (/sample-report) for a made-up business. It says so at the
// top and bottom, links to its own PDF and invites the visitor to run their own free check.
export function reportHtml(m, token, opts = {}) {
  const sample = Boolean(opts.sample);
  const pdfHref = sample ? '/sample-report.pdf' : `/r/${e(token)}.pdf`;
  const host = (() => { try { return new URL(m.url).host; } catch { return m.url; } })();
  const cat = m.categories.map((c) => `<li class="cat"><span>${e(c.label)}</span><span>${c.score === null ? 'not run' : `${c.score}/100`}</span><div class="bar" aria-hidden="true"><span class="w${Math.round((c.score ?? 0) / 5) * 5}"></span></div></li>`).join('');
  const finding = (x, n) => `<li class="r-item"><div class="r-head">${n ? `<span class="rnum">${n}</span>` : ''}<span class="badge st-${x.status}">${LABEL[x.status]}</span><h3>${e(x.title)}</h3></div>
    <p>${e(x.found)}</p>${x.why ? `<p><strong>Why it matters:</strong> ${e(x.why)}</p>` : ''}${x.fix && x.status !== 'pass' ? `<p><strong>The fix:</strong> ${e(x.fix)}</p>` : ''}</li>`;
  const plan = m.plan.map((p) => `<div class="phase"><h3><span class="days">${p.days}</span> days</h3><ul>${p.items.map((i) => `<li><strong>${e(i.title)}.</strong> ${e(i.fix)}</li>`).join('')}</ul></div>`).join('');
  const pk = m.packages.map((p) => `<div class="pkg${p.recommended ? ' rec' : ''}">${p.recommended ? '<p class="tag">Suggested for this report</p>' : ''}<h3>${e(p.name)}</h3><p class="price">${e(priceLine(p))}</p><p>${e(p.summary)}</p><ul>${p.includes.map((i) => `<li>${e(i)}</li>`).join('')}</ul></div>`).join('');
  const all = ['crawl', 'schema', 'content', 'nap', 'trust'].map((k) => {
    const fs = m.findings.filter((x) => x.cat === k);
    return `<h3 class="cat-h">${e(m.categories.find((c) => c.key === k).label)}</h3><div class="tbl"><table><thead><tr><th scope="col">Result</th><th scope="col">Check</th><th scope="col">What we found</th></tr></thead><tbody>${fs.map((x) => `<tr><td><span class="badge st-${x.status}">${LABEL[x.status]}</span></td><td>${e(x.title)}</td><td>${e(x.found)}</td></tr>`).join('')}</tbody></table></div>`;
  }).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="description" content="${sample ? 'A sample of the free AI Visibility Report, for a made-up business' : `AI Visibility Report for ${e(m.business)}`}: score, top problems, quick wins and a 30/60/90 day plan.">
<title>${sample ? 'Sample AI Visibility Report' : `AI Visibility Report: ${e(m.business)}`} | Gleyde Marketing</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/sora-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/report.css">
</head>
<body class="report">
<a class="skip" href="#main">Skip to content</a>
<header class="r-top no-print"><div class="wrap"><a class="brand" href="/" aria-label="Gleyde Marketing, home"><img class="brand-logo" src="/brand/logo.svg" width="341" height="64" alt=""></a>
<div class="actions"><a class="btn" href="${pdfHref}" download>Download PDF</a><button class="btn ghost" type="button" id="print">Print</button></div></div></header>
<main id="main" class="wrap r-main">
  ${sample ? `<aside class="sample-note" aria-label="About this sample"><p><strong>This is a sample report.</strong> ${e(m.business)} is a made-up business and its website is not real. Everything else is what the free check really produces: the same checks, the same explanations and the same fix plan, written about your own website.</p><a class="btn" href="/#check">Run my free check</a></aside>` : ''}
  <section class="r-cover">
    <p class="eyebrow">${sample ? 'Sample ' : ''}AI Visibility Report · ${e(fmtDate(m.checkedAt))}</p>
    <h1>${e(m.business)}</h1>
    <p class="lead">${e(m.industry)} · ${e(m.city)}${m.state ? ', ' + e(m.state) : ''} · ${e(host)}</p>
    <div class="score-head">
      <div class="ring" role="img" aria-label="${m.score === null ? 'Not scored' : `Score ${m.score} out of 100`}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="52"/><circle class="val" cx="60" cy="60" r="52" stroke-dasharray="326.7" stroke-dashoffset="${(326.7 * (1 - (m.score ?? 0) / 100)).toFixed(1)}" transform="rotate(-90 60 60)"/></svg><div class="num">${m.score === null ? '—' : m.score}<small>out of 100</small></div></div>
      <div><p class="tier tier-${m.grade.label.toLowerCase().replace(/ /g, "-")}">${e(m.grade.label)}</p>
        <p>${m.counts.pass} passed · ${m.counts.warn} warning${m.counts.warn === 1 ? '' : 's'} · ${m.counts.fail} failed · ${m.counts.skip} could not run. We read ${m.pages.length} page${m.pages.length === 1 ? '' : 's'} of your site.</p>
        <ul class="cats" aria-label="Scores by category">${cat}</ul></div>
    </div>
  </section>

  <section aria-labelledby="top-h"><h2 id="top-h">Top ${m.top.length} problems</h2>
    ${m.top.length ? `<ol class="r-list">${m.top.map((x, i) => finding(x, i + 1)).join('')}</ol>` : '<p class="center">No failing or warning checks. Your foundations are in good shape.</p>'}</section>

  <section aria-labelledby="qw-h"><h2 id="qw-h">Quick wins</h2>
    <p class="section-intro muted">Fixes that usually take hours, not weeks.</p>
    ${m.quick.length ? `<ul class="qw">${m.quick.map((x) => `<li><strong>${e(x.title)}:</strong> ${e(x.fix)}</li>`).join('')}</ul>` : '<p class="center">No quick wins left: nice work.</p>'}</section>

  <section aria-labelledby="plan-h"><h2 id="plan-h">30 / 60 / 90 day fix plan</h2>
    <div class="plan">${plan}</div></section>

  <section aria-labelledby="pk-h" class="break-before"><h2 id="pk-h">What we would do for you</h2>
    <p class="section-intro muted">Our team makes these fixes remotely on a monthly plan. The setup fee is paid once, and there is no minimum term. We cannot promise rankings or that any AI tool will name you: results depend on your business and your market. We can promise the work above, done properly, and a monthly report of what changed.</p>
    <div class="pkgs">${pk}</div>
    ${sample ? `<div class="result-cta no-print"><h3>See your own report</h3><p class="muted">The free check reads your public website and builds this same report about your business. It takes about a minute.</p><div class="actions"><a class="btn" href="/#check">Run my free check</a><a class="btn ghost" href="/#book">Book a meeting</a></div></div>` : `<div class="result-cta no-print"><h3>Talk it through</h3><p class="muted">Book a free 15-minute online walkthrough with ${e(BRAND.meetingWith)}.</p><div class="actions"><a class="btn" href="/#book">Book a walkthrough</a><a class="btn ghost" href="mailto:${e(BRAND.contactEmail)}">${e(BRAND.contactEmail)}</a></div></div>`}</section>

  <section aria-labelledby="all-h" class="break-before"><h2 id="all-h">Every check</h2>${all}
    <p class="muted small mt-1">How this report was made: on ${e(fmtDate(m.checkedAt))} we read these public pages: ${m.pages.map((p) => e(p)).join(', ')}. Checks marked “Not run” could not run and do not count toward the score. This is an automated review of public information, not a prediction of whether any AI tool will mention your business.</p></section>
</main>
<footer class="site-footer"><div class="wrap">${sample ? '<p>Sample report: the business and website in it are made up.</p>' : ''}<p>Prepared by ${e(BRAND.division)}, a division of ${e(BRAND.company)} · ${e(BRAND.contactEmail)}</p></div></footer>
<script src="/report.js" type="module"></script>
</body>
</html>`;
}
