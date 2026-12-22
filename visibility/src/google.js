// Google Calendar: every booked meeting gets its own Google Calendar event on the info@ calendar
// (BRAND.meetingHost), with its own Google Meet link and the business, Tristan and Sam as guests.
// Google Meet lets the people invited on the event (and anyone signed in on gleydetechnologies.com)
// straight in; anyone else has to knock and be let in (the "Trusted" meeting access, Google's default).
//
// Setup (Tristan, 2026-12-15): Worker secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from a Google
// Cloud OAuth client ("Internal" app on gleydetechnologies.com, redirect URI below). An owner then presses
// "Connect Google" on the /team Calendar page and signs in as info@. The refresh token is kept in D1,
// encrypted with a key derived from GOOGLE_CLIENT_SECRET, so the database alone cannot use it.
//
// Until that is done, or if Google fails at booking time, meetings fall back to the shared room
// (env.MEETING_VIDEO_URL), exactly as before. A booking never fails because of Google.

import { HttpError, json, randomToken } from './http.js';
import { BRAND, MEETINGS } from './config.js';

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
// drive.file: only files this site made itself (the weekly backup copy, src/cc/drive-backup.js)
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `openid email ${CALENDAR_SCOPE} ${DRIVE_SCOPE}`;
const REDIRECT_PATH = '/api/cc/google/callback';
const enc = new TextEncoder();
const now = () => Date.now();

export const googleConfigured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const googleRedirectUri = (base) => `${base}${REDIRECT_PATH}`;

let ready = false;
export async function ensureGoogleSchema(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS google_auth (id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, token_enc TEXT NOT NULL, connected_by INTEGER, connected_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS google_states (state TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL)').run();
  try { await env.DB.prepare('ALTER TABLE meetings ADD COLUMN google_event_id TEXT').run(); } catch { /* already there */ }
  try { await env.DB.prepare('ALTER TABLE google_auth ADD COLUMN scopes TEXT').run(); } catch { /* already there */ }
  ready = true;
}

// ---------- refresh token at rest: AES-GCM, key = SHA-256 of the client secret ----------
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aesKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`gleyde-google:${env.GOOGLE_CLIENT_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(text)));
  return `${b64(iv)}.${b64(ct)}`;
}
async function open(env, sealed) {
  const [iv, ct] = String(sealed).split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(env), unb64(ct)));
}

// ---------- owner: status, connect, callback, disconnect ----------
// Read-only on purpose: the Calendar page must still open on days the free D1 write quota is used up
// (making the tables is a write), so a missing table just means "not connected yet".
export async function googleStatus(env) {
  let row = null;
  try { row = await env.DB.prepare('SELECT * FROM google_auth WHERE id = 1').first(); } catch { /* table not made yet */ }
  return { configured: googleConfigured(env), connected: Boolean(row && googleConfigured(env)), email: row?.email || null, connectedAt: row?.connected_at || null, host: BRAND.meetingHost, drive: String(row?.scopes || '').split(' ').includes(DRIVE_SCOPE) };
}

export async function googleConnectUrl(env, me, base) {
  if (!googleConfigured(env)) throw new HttpError(503, 'Google is not set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the Worker first.');
  await ensureGoogleSchema(env);
  const state = randomToken(24);
  await env.DB.prepare('DELETE FROM google_states WHERE expires < ?').bind(now()).run();
  await env.DB.prepare('INSERT INTO google_states (state, user_id, expires) VALUES (?, ?, ?)').bind(state, me.id, now() + 10 * 60e3).run();
  const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: googleRedirectUri(base), response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent', login_hint: BRAND.meetingHost, state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

// Google sends the browser back here. The sign-in cookie is SameSite=Strict, so it is not sent on this
// cross-site redirect: the one-time state (made by a signed-in owner, 10 minutes) is what is checked.
export async function googleCallback(req, env, base, fetchImpl = fetch) {
  const url = new URL(req.url);
  const back = (r) => new Response(null, { status: 303, headers: { location: `${base}/team/#/calendar?google=${r}`, 'cache-control': 'no-store' } });
  if (!googleConfigured(env)) return back('notsetup');
  await ensureGoogleSchema(env);
  const state = url.searchParams.get('state') || '';
  const st = state ? await env.DB.prepare('SELECT user_id, expires FROM google_states WHERE state = ?').bind(state).first() : null;
  if (st) await env.DB.prepare('DELETE FROM google_states WHERE state = ?').bind(state).run();
  if (!st || st.expires < now()) return back('expired');
  const owner = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND active = 1").bind(st.user_id).first();
  if (!owner) return back('expired');
  const code = url.searchParams.get('code');
  if (!code) return back('cancelled');
  const r = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: googleRedirectUri(base), grant_type: 'authorization_code' }),
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.refresh_token) return back('failed');
  // Google lets each permission be unticked: meetings need the calendar one, the backup copy can wait
  if (tok.scope && !tok.scope.split(' ').includes(CALENDAR_SCOPE)) return back('nocalendar');
  // the id_token came straight from Google over TLS in answer to our own request: read its email
  let email = '';
  try { email = String(JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch { /* none */ }
  if (email !== BRAND.meetingHost.toLowerCase()) return back('wrongaccount');
  await env.DB.prepare('INSERT INTO google_auth (id, email, token_enc, connected_by, connected_at, scopes) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email = excluded.email, token_enc = excluded.token_enc, connected_by = excluded.connected_by, connected_at = excluded.connected_at, scopes = excluded.scopes')
    .bind(email, await seal(env, tok.refresh_token), owner.id, now(), tok.scope || null).run();
  cached = null;
  return back('ok');
}

export async function googleDisconnect(env) {
  await ensureGoogleSchema(env);
  await env.DB.prepare('DELETE FROM google_auth WHERE id = 1').run();
  cached = null;
}

// ---------- calling Google ----------
let cached = null; // { token, until }
async function accessToken(env, fetchImpl) {
  if (cached && cached.until > now() + 60e3) return cached.token;
  const row = await env.DB.prepare('SELECT token_enc FROM google_auth WHERE id = 1').first();
  if (!row) return null;
  const r = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: await open(env, row.token_enc), grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(8000),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error(`Google sign-in answered HTTP ${r.status}${t.error ? ` (${t.error})` : ''}`);
  cached = { token: t.access_token, until: now() + (Number(t.expires_in) || 3000) * 1000 };
  return cached.token;
}

export const googleAccessToken = accessToken;

const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

// Make the meeting's own Google event + Meet link. Returns { eventId, link } or { error } (never throws).
// sendUpdates=none: the site sends its own confirmation email, so Google sends nothing.
export async function createMeetEvent(env, { meetingId, start, end, summary, description, prospect }, fetchImpl = fetch) {
  if (!googleConfigured(env)) return { error: 'Google not set up' };
  try {
    await ensureGoogleSchema(env);
    const token = await accessToken(env, fetchImpl);
    if (!token) return { error: 'Google not connected' };
    const attendees = [];
    for (const a of BRAND.meetingTeam) if (a.toLowerCase() !== BRAND.meetingHost.toLowerCase()) attendees.push({ email: a });
    if (prospect?.email) attendees.push({ email: prospect.email, ...(prospect.name ? { displayName: prospect.name } : {}) });
    const body = {
      summary, description,
      start: { dateTime: new Date(start).toISOString(), timeZone: MEETINGS.timezone },
      end: { dateTime: new Date(end).toISOString(), timeZone: MEETINGS.timezone },
      attendees,
      guestsCanInviteOthers: false,
      reminders: { useDefault: true },
      conferenceData: { createRequest: { requestId: `gleyde-meeting-${meetingId}-${randomToken(6)}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    };
    const r = await fetchImpl(`${CAL}?conferenceDataVersion=1&sendUpdates=none`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    const ev = await r.json().catch(() => ({}));
    if (!r.ok || !ev.id) return { error: `Google Calendar answered HTTP ${r.status}` };
    let link = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
    // the Meet link is usually made at once; if Google is still making it, ask once more
    if (!link) {
      await new Promise((res) => setTimeout(res, 1500));
      const g = await fetchImpl(`${CAL}/${encodeURIComponent(ev.id)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
      const ev2 = await g.json().catch(() => ({}));
      link = ev2.hangoutLink || ev2.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
    }
    if (!link || !/^https:\/\/meet\.google\.com\//.test(link)) return { eventId: ev.id, error: 'Google made the event but no Meet link' };
    return { eventId: ev.id, link };
  } catch (e) {
    return { error: e.name === 'TimeoutError' ? 'Google timed out' : String(e.message || 'Google request failed').slice(0, 120) };
  }
}

export async function deleteMeetEvent(env, eventId, fetchImpl = fetch) {
  if (!eventId || !googleConfigured(env)) return false;
  try {
    const token = await accessToken(env, fetchImpl);
    if (!token) return false;
    const r = await fetchImpl(`${CAL}/${encodeURIComponent(eventId)}?sendUpdates=none`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    return r.ok || r.status === 404 || r.status === 410;
  } catch { return false; }
}

// Move a meeting's Google event to a new time (the prospect picked a new time on /m/<token>). The Meet
// link stays the same. sendUpdates=none: the site emails the prospect itself. Returns true when moved.
export async function moveMeetEvent(env, eventId, { start, end }, fetchImpl = fetch) {
  if (!eventId || !googleConfigured(env)) return false;
  try {
    const token = await accessToken(env, fetchImpl);
    if (!token) return false;
    const r = await fetchImpl(`${CAL}/${encodeURIComponent(eventId)}?sendUpdates=none`, {
      method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ start: { dateTime: new Date(start).toISOString(), timeZone: MEETINGS.timezone }, end: { dateTime: new Date(end).toISOString(), timeZone: MEETINGS.timezone } }),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch { return false; }
}

// Used by both booking paths: make the Google event, store it on the meeting, and say which link to use.
export async function meetingRoom(env, meeting, fallback) {
  const g = await createMeetEvent(env, meeting);
  if (g.eventId) {
    try { await env.DB.prepare('UPDATE meetings SET google_event_id = ?, video_link = COALESCE(?, video_link) WHERE id = ?').bind(g.eventId, g.link || null, meeting.meetingId).run(); } catch { /* the emails still carry the link */ }
  }
  return g.link ? { video: g.link, google: true } : { video: fallback, google: false, note: g.error };
}

export { REDIRECT_PATH, json };
