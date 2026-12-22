// The owners' backup (Dec 21 2026 gaps review: the only copy of the business's records was the Cloudflare
// database itself). An owner presses "Download backup" on Owner > Overview and gets one JSON file with every
// business table, to keep somewhere private outside Cloudflare. It is a copy to read, or to rebuild from by
// hand if the database is ever lost; it is not a one-press restore.
//
// Never in the file: anything that signs someone in (password hashes, sessions, sign-in and reset links,
// the Google connection, 2-step secrets), short-lived counters, and the pool of businesses not handed out
// yet (hundreds of thousands of rows that are reloaded from Overture Maps, not business records).
// A table added later is included by itself unless it is listed in leaveOut.

export const BACKUP = {
  version: 1,
  // tables never copied, each with the reason the file gives
  leaveOut: {
    sessions: 'team sign-in sessions',
    client_sessions: 'client sign-in sessions',
    client_login_links: 'one-time client sign-in links',
    password_resets: 'password reset links',
    signup_tokens: 'account confirmation links',
    google_auth: 'the Google Calendar connection (connect again on the Calendar page)',
    google_states: 'Google sign-in steps in progress',
    rate_limits: 'short-lived request counters',
    site_visitors: 'the one-day visitor codes (deleted every day)',
    lead_pool: 'businesses not handed out yet (reloaded from Overture Maps)',
    lead_pool_stats: 'counts of the lead pool',
    lead_sync_days: 'which lead files were loaded',
    dnc_registry: 'the national Do Not Call Registry lists (download them again from the FTC)',
    d1_migrations: 'database setup history',
  },
  // columns never copied, in any table
  secretColumn: /^(pass_hash|salt|token_hash|token_enc|totp_secret|totp_pending|recovery_codes)$/,
  // a table bigger than this is cut off and marked, so one runaway table cannot stop the download
  maxRowsPerTable: 50000,
  pageRows: 2000,
  // owners are reminded on Home when the newest download is older than this
  remindAfterDays: 7,
};

const dayStamp = (t) => new Date(t).toISOString().slice(0, 10);

export async function buildBackup(env, me, now = Date.now()) {
  const names = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()).results
    .map((r) => r.name).filter((n) => /^[A-Za-z0-9_]+$/.test(n) && !/^(sqlite_|_cf_)/.test(n));
  const tables = {}, counts = {}, leftOut = {}, cutOff = [];
  for (const name of names) {
    if (BACKUP.leaveOut[name]) { leftOut[name] = BACKUP.leaveOut[name]; continue; }
    const rows = [];
    for (let off = 0; ; off += BACKUP.pageRows) {
      const { results } = await env.DB.prepare(`SELECT * FROM "${name}" LIMIT ? OFFSET ?`).bind(BACKUP.pageRows, off).all();
      for (const r of results) {
        for (const k of Object.keys(r)) if (BACKUP.secretColumn.test(k)) delete r[k];
        rows.push(r);
      }
      if (results.length < BACKUP.pageRows) break;
      if (rows.length >= BACKUP.maxRowsPerTable) { cutOff.push(name); break; }
    }
    tables[name] = rows;
    counts[name] = rows.length;
  }
  return {
    filename: `gleyde-marketing-backup-${dayStamp(now)}.json`,
    backup: {
      what: 'Gleyde Marketing: backup of the business records',
      version: BACKUP.version,
      madeAt: new Date(now).toISOString(),
      madeBy: me?.name || null,
      note: 'Times are milliseconds since 1970 (UTC). No passwords, sign-in links or sessions are in this file. It holds names, emails and phone numbers, so keep it private.',
      leftOut,
      cutOff,
      counts,
      tables,
    },
  };
}

// when an owner last had a new copy outside Cloudflare, downloaded or saved to Google Drive
export async function lastBackupAt(env) {
  try { return (await env.DB.prepare("SELECT MAX(created_at) t FROM activity_log WHERE action IN ('backup_downloaded', 'backup_drive')").first('t')) || null; } catch { return null; }
}
