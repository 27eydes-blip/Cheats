// The closing brief (Tristan, 2026-12-18): what whoever books a meeting from /team must fill in so
// Sam and Tristan have everything for the closing meeting. Fields live in config.js
// (MEETINGS.closingBrief); this file checks them on the server and turns them into text.
import { MEETINGS } from '../config.js';
import { HttpError } from '../http.js';

const FIELDS = () => MEETINGS.closingBrief || [];

// Is this field needed, given the other answers?
const needed = (f, answers) => f.required !== false && (!f.whenNot || (Boolean(answers[f.whenNot.field]) && answers[f.whenNot.field] !== f.whenNot.value));

// Clean and check what the booking form sent. Returns { id: answer } with only known fields.
// Throws a 400 naming the first missing or wrong field.
export function readBrief(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const f of FIELDS()) {
    const v = String(src[f.id] ?? '').trim().slice(0, f.max || 200);
    if (f.type === 'choice' && v && !f.options.includes(v)) throw new HttpError(400, `Pick an answer for "${f.label}".`);
    out[f.id] = v;
  }
  for (const f of FIELDS()) {
    if (needed(f, out) && !out[f.id]) throw new HttpError(400, `${f.type === 'choice' ? 'Pick an answer for' : 'Fill in'} "${f.label}". Sam and Tristan need it for the closing meeting.`);
  }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

// [label, answer] pairs in the config order, for the Calendar and the owners' email.
export function briefRows(brief) {
  let b = brief;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== 'object') return [];
  return [...FIELDS(), ...(MEETINGS.closingBriefRetired || [])].filter((f) => b[f.id]).map((f) => [f.label, String(b[f.id])]);
}

export const briefText = (brief) => briefRows(brief).map(([l, v]) => `${l}: ${v}`).join('\n');

// The prospect's first name on a /team booking (Tristan, 2026-12-20). A meeting was booked with no
// contact name and no live confirmation, and nobody showed. The caller must get a real first name on
// the call, so job titles and fillers are refused. Returns the cleaned name or throws a 400.
const NOT_A_NAME = new Set(['owner', 'the owner', 'manager', 'the manager', 'boss', 'receptionist', 'front desk', 'office',
  'office manager', 'staff', 'unknown', 'n/a', 'na', 'none', 'no name', 'idk', 'not sure', 'sir', 'maam', "ma'am", 'mr', 'mrs', 'ms',
  'miss', 'dr', 'doctor', 'customer', 'prospect', 'test', 'him', 'her', 'them', 'guy', 'lady', 'woman', 'man', 'person', 'someone']);
export function readFirstName(input, business) {
  const v = String(input ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
  const low = v.toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?]+$/, '');
  const biz = String(business || '').trim().toLowerCase();
  if (!v || (v.match(/\p{L}/gu) || []).length < 2 || NOT_A_NAME.has(low) || (biz && low === biz)) {
    throw new HttpError(400, 'Enter their first name, as they said it on the call (not "owner" or the business name). No name, no booking: log Callback and try again.');
  }
  return v;
}

// The caller ticked "they said yes" after reading back the day, time, name and email.
export function readConfirmedLive(input) {
  if (input !== true) throw new HttpError(400, 'Read the day, time, their first name and email back to them, and tick the box once they say yes.');
  return true;
}
