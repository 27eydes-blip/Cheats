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
