// Calling-hours rules and time zones. The rules themselves live in config.js (CALLING_HOURS).

import { CALLING_HOURS } from './config.js';

// Primary time zone per state. States split across zones use the zone most of the population is in;
// the caller screen says so (see SPLIT_STATES) so callers double-check.
const STATE_TZ = {
  AL: 'America/Chicago', AK: 'America/Anchorage', AZ: 'America/Phoenix', AR: 'America/Chicago', CA: 'America/Los_Angeles', CO: 'America/Denver',
  CT: 'America/New_York', DE: 'America/New_York', DC: 'America/New_York', FL: 'America/New_York', GA: 'America/New_York', HI: 'Pacific/Honolulu',
  ID: 'America/Boise', IL: 'America/Chicago', IN: 'America/Indiana/Indianapolis', IA: 'America/Chicago', KS: 'America/Chicago', KY: 'America/New_York',
  LA: 'America/Chicago', ME: 'America/New_York', MD: 'America/New_York', MA: 'America/New_York', MI: 'America/Detroit', MN: 'America/Chicago',
  MS: 'America/Chicago', MO: 'America/Chicago', MT: 'America/Denver', NE: 'America/Chicago', NV: 'America/Los_Angeles', NH: 'America/New_York',
  NJ: 'America/New_York', NM: 'America/Denver', NY: 'America/New_York', NC: 'America/New_York', ND: 'America/Chicago', OH: 'America/New_York',
  OK: 'America/Chicago', OR: 'America/Los_Angeles', PA: 'America/New_York', RI: 'America/New_York', SC: 'America/New_York', SD: 'America/Chicago',
  TN: 'America/Chicago', TX: 'America/Chicago', UT: 'America/Denver', VT: 'America/New_York', VA: 'America/New_York', WA: 'America/Los_Angeles',
  WV: 'America/New_York', WI: 'America/Chicago', WY: 'America/Denver', PR: 'America/Puerto_Rico',
};
export const SPLIT_STATES = new Set(['FL', 'TX', 'KY', 'TN', 'IN', 'MI', 'KS', 'NE', 'ND', 'SD', 'OR', 'ID', 'AK']);

export const timezoneForState = (st) => STATE_TZ[String(st || '').toUpperCase()] || null;

// local hour, minute and weekday (0 = Sunday) in a time zone
export function localParts(tz, at = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { hour: Number(p.hour), minute: Number(p.minute), weekday: wd };
}

// -> { ok, reason, local: "2:15 PM", tz, window: "8 AM to 9 PM", unknown }
export function callingWindow(state, tz, at = Date.now()) {
  const st = String(state || '').toUpperCase();
  const zone = tz || timezoneForState(st);
  const rule = CALLING_HOURS.states[st] || CALLING_HOURS.default;
  const fmtH = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const windowText = `${fmtH(rule.start)} to ${fmtH(rule.end)}${rule.sundayStart ? ` (Sundays from ${fmtH(rule.sundayStart)})` : ''}`;
  if (!zone) return { ok: false, unknown: true, reason: 'Unknown time zone: add the lead’s state before calling.', window: windowText };
  const { hour, minute, weekday } = localParts(zone, at);
  const start = weekday === 0 && rule.sundayStart ? rule.sundayStart : rule.start;
  const ok = hour >= start && hour < rule.end;
  const local = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', weekday: 'short' }).format(new Date(at));
  return {
    ok,
    tz: zone,
    local,
    window: windowText,
    split: SPLIT_STATES.has(st),
    reason: ok ? `It is ${local} for this lead. Allowed: ${windowText}.` : `Do not call: it is ${local} for this lead (allowed ${windowText}, ${st ? st + ' rules' : 'federal rule'}).`,
    minutesLeft: ok ? (rule.end - hour) * 60 - minute : 0,
  };
}
