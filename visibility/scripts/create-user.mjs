// Create a Command Center user (or reset a password) directly in D1.
//   node scripts/create-user.mjs --email sam@example.com --name "Sam Eyde III" --role admin --payout sam [--remote]
// Prints a temporary password once (or use --password). Uses the same PBKDF2 hashing as the Worker.
// Without --remote it writes to the local dev database (wrangler dev); with --remote, to production.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { hashPassword, passwordProblem } from '../src/cc/auth.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
const email = String(args.email || '').toLowerCase();
const name = String(args.name || '');
const role = args.role === 'admin' ? 'admin' : 'caller';
const payout = ['sam', 'tristan'].includes(args.payout) ? args.payout : null;
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length < 2) {
  console.error('Usage: node scripts/create-user.mjs --email you@example.com --name "Full Name" --role admin|caller [--payout sam|tristan] [--password ...] [--remote]');
  process.exit(1);
}
const password = typeof args.password === 'string' ? args.password : randomBytes(12).toString('base64url');
const problem = passwordProblem(password);
if (problem) { console.error(problem); process.exit(1); }
const h = await hashPassword(password);
const q = (s) => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
const sql = `INSERT INTO users (email, name, role, pass_hash, salt, payout_key, must_change_pw, created_at) VALUES (${q(email)}, ${q(name)}, ${q(role)}, ${q(h.hash)}, ${q(h.salt)}, ${q(payout)}, 1, ${Date.now()})
ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role, pass_hash = excluded.pass_hash, salt = excluded.salt, payout_key = excluded.payout_key, must_change_pw = 1, active = 1;`;
execFileSync('npx', ['wrangler', 'd1', 'execute', 'visibility-db', args.remote ? '--remote' : '--local', '--command', sql], { stdio: 'inherit' });
console.log(`\n${role} ${email} is ready. Password (shown once): ${password}\nSign in at /team/. They must choose a new password when they first sign in.`);
