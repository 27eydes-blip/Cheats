// A Cloudflare D1-compatible wrapper over node:sqlite, so the Worker's real SQL runs in tests.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a))); }
  async first(col) {
    const row = this.db.prepare(this.sql).get(...this.args);
    if (!row) return null;
    const o = { ...row };
    return col ? o[col] : o;
  }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map((r) => ({ ...r })), success: true }; }
  async run() { return this.runNow(); }
  runNow() {
    const s = this.db.prepare(this.sql);
    if (/\breturning\b/i.test(this.sql)) return { results: s.all(...this.args).map((r) => ({ ...r })), success: true, meta: {} };
    const r = s.run(...this.args);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async raw() { return this.db.prepare(this.sql).all(...this.args).map((r) => Object.values(r)); }
}

export function makeD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(join(root, 'migrations')).sort()) db.exec(readFileSync(join(root, 'migrations', f), 'utf8'));
  return {
    _db: db,
    prepare: (sql) => new Stmt(db, sql),
    // like D1, a batch is one transaction that nothing else can run in the middle of
    batch: async (stmts) => { const out = []; db.exec('BEGIN'); try { for (const s of stmts) out.push(s.runNow()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return out; },
    exec: async (sql) => { db.exec(sql); return { count: 1 }; },
  };
}

// Test callers are put in the database directly, so they never ticked "I agree" on Create account.
// This marks every caller as having agreed to the current caller terms (the terms gate has its own test).
export async function acceptTerms(env) {
  const { CALLER_TERMS } = await import('../src/config.js');
  await env.DB.prepare("UPDATE users SET terms_version = ?, terms_at = ? WHERE role = 'caller' AND terms_version IS NULL").bind(CALLER_TERMS.version, Date.now()).run();
}
