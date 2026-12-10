// 0-100 score. Inside a category: pass = full weight, warn = half, fail = 0, skip = left out
// of the total (a check that could not run never counts for or against). Category scores are
// then weighted by CATEGORY_WEIGHTS; a category where nothing ran is left out entirely.

import { CATEGORY_WEIGHTS } from '../config.js';

export const CATEGORIES = {
  crawl: 'Crawlability',
  schema: 'Structured data',
  content: 'Content',
  nap: 'Business info consistency',
  trust: 'Trust signals',
};

const VALUE = { pass: 1, warn: 0.5, fail: 0 };

export function score(findings) {
  const cats = {};
  for (const key of Object.keys(CATEGORIES)) {
    const fs = findings.filter((f) => f.cat === key && f.status !== 'skip' && f.weight > 0);
    const possible = fs.reduce((s, f) => s + f.weight, 0);
    const earned = fs.reduce((s, f) => s + f.weight * VALUE[f.status], 0);
    cats[key] = { label: CATEGORIES[key], score: possible ? Math.round((100 * earned) / possible) : null, ran: fs.length, skipped: findings.filter((f) => f.cat === key && f.status === 'skip').length };
  }
  let num = 0, den = 0;
  for (const [key, c] of Object.entries(cats)) if (c.score !== null) { num += CATEGORY_WEIGHTS[key] * c.score; den += CATEGORY_WEIGHTS[key]; }
  const ran = findings.filter((f) => f.status !== 'skip').length;
  return { overall: den && ran >= 8 ? Math.round(num / den) : null, categories: cats, ran, total: findings.length };
}

export function grade(n) {
  if (n === null || n === undefined) return { label: 'Not scored', tone: 'muted' };
  if (n >= 85) return { label: 'Dominant', tone: 'pass' };
  if (n >= 65) return { label: 'Visible', tone: 'warn' };
  if (n >= 40) return { label: 'Barely There', tone: 'fail' };
  return { label: 'Invisible', tone: 'fail' };
}

// biggest problems first: fails before warns, heavier checks first
export function topProblems(findings, n = 5) {
  const rank = { fail: 0, warn: 1 };
  return findings.filter((f) => f.status === 'fail' || f.status === 'warn')
    .sort((a, b) => rank[a.status] - rank[b.status] || b.weight - a.weight)
    .slice(0, n);
}

const impact = (f) => f.weight * (f.status === 'fail' ? 2 : 1);

export function quickWins(findings, n = 5) {
  return findings.filter((f) => (f.status === 'fail' || f.status === 'warn') && f.effort === 'quick')
    .sort((a, b) => impact(b) - impact(a))
    .slice(0, n);
}

// "Potential score if fixed": the same score() run again with problems marked as passing. It is an
// estimate of the audit score only (never of rankings or AI mentions), and it is computed, not
// invented: each fix's gain is the score with just that problem fixed, minus today's score.
export function potential(findings, n = 5) {
  const now = score(findings).overall;
  if (now === null) return null;
  const top = topProblems(findings, n);
  const fixedAs = (ids) => score(findings.map((f) => (ids.has(f.id) ? { ...f, status: 'pass' } : f))).overall;
  return {
    score: fixedAs(new Set(top.map((f) => f.id))),
    fixes: top.map((f) => ({ id: f.id, gain: fixedAs(new Set([f.id])) - now })),
  };
}
