// node scripts/rename-check.mjs — the enforcers are "the Hollows" (one: "a Hollow") everywhere: no "Tide Ward",
// no "Ward" as the force, no "Warden(s)" left in code, data, UI text or docs. Hospital wards (St Aldren's
// "Ward 9", "Ward orderly"), the Lantern Ward district and the Warden of the Cathedral are not the force.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter((f) => f && !f.startsWith('public/') && /\.(js|mjs|cjs|json|md|html)$/.test(f) && !/rename-(check|enforcers)/.test(f));
const bad = [];
for (const f of files) {
  if (f.endsWith('landmarks/hospital.js')) continue;
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => {
    if (l.includes('rename-migration')) return;   // old-save migration lines must name the old ids
    const s = l.replace(/Lantern Ward|Ward 9|Ward orderly|Warden of the Cathedral|"[nb]w_ward"|"lantern_ward"/g, '');
    if (/Tide Ward|\bWard\b|\bWARD\b|\bWardens?\b|tide_warden|\bward_|_ward\b| ward \||assault_ward/.test(s)) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
  });
}
const fac = JSON.parse(fs.readFileSync('src/data/factions.json', 'utf8')).factions.hollows;
const ok = !bad.length && fac?.name === 'The Hollows' && /masks/.test(fac.desc);
console.log(`${bad.length ? 'FAIL' : 'PASS'} no "Tide Ward" / "Ward" / "Warden" left: ${bad.length} line(s)`); bad.slice(0, 15).forEach((b) => console.log('  ' + b));
console.log(`${fac?.name === 'The Hollows' ? 'PASS' : 'FAIL'} faction: ${fac?.name} — ${fac?.desc}`);
process.exit(ok ? 0 : 1);
