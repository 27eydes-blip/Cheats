// A weekly copy of the backup in Google Drive (Tristan, Dec 22 2026: "finish backups"). It uses the Google
// connection the Calendar page already has (src/google.js), signed in as info@, with one extra permission:
// drive.file, which lets the site see only the files it made itself, nothing else in that Drive.
//
// The daily cron calls driveBackupIfDue: once a copy is older than DRIVE_BACKUP.everyDays it saves a new
// one, so a week that failed is tried again the next day. The newest DRIVE_BACKUP.keep copies stay; older
// ones go to Drive's trash (Google empties it after 30 days). Nothing happens until an owner has pressed
// Reconnect on the Calendar page and allowed Drive. An owner can also save a copy at any time.

import { HttpError } from '../http.js';
import { googleAccessToken, googleStatus } from '../google.js';
import { buildBackup } from './backup.js';

export const DRIVE_BACKUP = { folder: 'Gleyde Marketing backups', everyDays: 7, keep: 12 };
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const DAY = 86400e3;
const FOLDER = 'application/vnd.google-apps.folder';

export async function lastDriveBackupAt(env) {
  try { return (await env.DB.prepare("SELECT MAX(created_at) t FROM activity_log WHERE action = 'backup_drive'").first('t')) || null; } catch { return null; }
}

// what the Backup card shows: is Drive allowed, when was the last copy, did the newest try fail
export async function driveBackupState(env) {
  const g = await googleStatus(env);
  let failed = null;
  const lastAt = await lastDriveBackupAt(env);
  try { failed = await env.DB.prepare("SELECT detail, created_at FROM activity_log WHERE action = 'backup_drive_failed' ORDER BY id DESC LIMIT 1").first(); } catch { /* no log yet */ }
  return { connected: g.connected, allowed: g.connected && g.drive, account: g.email, folder: DRIVE_BACKUP.folder, keep: DRIVE_BACKUP.keep, everyDays: DRIVE_BACKUP.everyDays, lastAt,
    failed: failed && failed.created_at > (lastAt || 0) ? { at: failed.created_at, why: failed.detail } : null };
}

async function call(token, url, init, fetchImpl) {
  const r = await fetchImpl(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init?.headers || {}) }, signal: AbortSignal.timeout(25000) });
  if (r.ok) return r;
  const e = await r.json().catch(() => ({}));
  const reason = e?.error?.errors?.[0]?.reason || e?.error?.status || '';
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason)) throw new Error('The Google Drive API is not turned on in the Google Cloud project yet.');
  if (/storageQuotaExceeded/i.test(reason)) throw new Error('The Google Drive is full.');
  if (r.status === 401 || /insufficient/i.test(reason)) throw new Error('Google Drive did not allow it. Press Reconnect on the Calendar page and allow Drive.');
  throw new Error(`Google Drive answered HTTP ${r.status}${reason ? ` (${reason})` : ''}`);
}

const list = async (token, q, fetchImpl) => (await (await call(token, `${FILES}?${new URLSearchParams({ q, orderBy: 'createdTime desc', pageSize: '100', fields: 'files(id,name)' })}`, {}, fetchImpl)).json()).files || [];

// Makes the file, saves it, and checks that Google kept every byte. Returns { name, rows, bytes, link }.
export async function saveToDrive(env, me = null, { now = Date.now(), fetchImpl = fetch } = {}) {
  const state = await driveBackupState(env);
  if (!state.allowed) throw new HttpError(409, state.connected ? 'Press Reconnect on the Calendar page and allow Google Drive first.' : 'Connect Google on the Calendar page first.');
  const token = await googleAccessToken(env, fetchImpl);
  const json = { 'content-type': 'application/json; charset=UTF-8' };
  let folder = (await list(token, `name = '${DRIVE_BACKUP.folder}' and mimeType = '${FOLDER}' and trashed = false`, fetchImpl))[0]?.id;
  if (!folder) folder = (await (await call(token, `${FILES}?fields=id`, { method: 'POST', headers: json, body: JSON.stringify({ name: DRIVE_BACKUP.folder, mimeType: FOLDER }) }, fetchImpl)).json()).id;

  const { filename, backup } = await buildBackup(env, me || { name: 'Weekly copy' }, now);
  const body = new TextEncoder().encode(JSON.stringify(backup));
  const start = await call(token, `${UPLOAD}?uploadType=resumable&fields=id,name,size,webViewLink`, { method: 'POST', headers: { ...json, 'x-upload-content-type': 'application/json', 'x-upload-content-length': String(body.byteLength) }, body: JSON.stringify({ name: filename, parents: [folder], mimeType: 'application/json' }) }, fetchImpl);
  const to = start.headers.get('location') || '';
  if (!/^https:\/\/www\.googleapis\.com\//.test(to)) throw new Error('Google Drive did not start the upload.');
  const f = await (await call(token, to, { method: 'PUT', headers: { 'content-type': 'application/json' }, body }, fetchImpl)).json();
  if (Number(f.size) !== body.byteLength) throw new Error('Google Drive kept a different size than was sent.');

  // Only our own dated files in our own folder. Housekeeping must not turn a saved copy into a failure.
  try {
    const old = (await list(token, `'${folder}' in parents and trashed = false`, fetchImpl)).filter((x) => /^gleyde-marketing-backup-\d{4}-\d\d-\d\d\.json$/.test(x.name)).slice(DRIVE_BACKUP.keep);
    for (const x of old) await call(token, `${FILES}/${encodeURIComponent(x.id)}`, { method: 'PATCH', headers: json, body: '{"trashed":true}' }, fetchImpl);
  } catch (e) { console.error(JSON.stringify({ at: 'drive-backup/old copies', error: String(e?.message || e).slice(0, 200) })); }
  return { name: f.name || filename, rows: Object.values(backup.counts).reduce((a, b) => a + b, 0), bytes: body.byteLength, link: /^https:\/\/drive\.google\.com\//.test(f.webViewLink || '') ? f.webViewLink : null };
}

const record = (env, userId, action, detail, now) => env.DB.prepare('INSERT INTO activity_log (user_id, action, target, detail, created_at) VALUES (?, ?, NULL, ?, ?)').bind(userId, action, String(detail).slice(0, 500), now).run();

// One copy, written to the activity log either way. A failure shows on Home until a copy is saved.
export async function driveBackup(env, me = null, opt = {}) {
  const now = opt.now || Date.now();
  try {
    const r = await saveToDrive(env, me, { ...opt, now });
    await record(env, me?.id || null, 'backup_drive', `${r.name}, ${r.rows.toLocaleString('en-US')} rows`, now);
    return r;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const why = e?.name === 'TimeoutError' ? 'Google Drive took too long to answer.' : String(e?.message || e);
    try { await record(env, me?.id || null, 'backup_drive_failed', why, now); } catch { /* the alert below still goes out */ }
    throw new Error(why);
  }
}

export async function driveBackupIfDue(env, opt = {}) {
  const now = opt.now || Date.now(), s = await driveBackupState(env);
  // half a day of slack, so a copy made at 13:05 is due again at 13:00 a week later
  if (!s.allowed || (s.lastAt && now - s.lastAt < (DRIVE_BACKUP.everyDays - 0.5) * DAY)) return null;
  return driveBackup(env, null, { ...opt, now });
}
