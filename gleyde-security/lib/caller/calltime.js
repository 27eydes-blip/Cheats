/* Call-time warnings: is it a reasonable hour to call this business, in ITS time zone?

   DRAFT, NOT LEGAL ADVICE. The federal rule (TCPA, 47 CFR 64.1200(c)(1)) is no sales calls
   before 8 am or after 9 pm at the called party's location. Some states are stricter; the
   table below lists the ones we know of and is for a lawyer to confirm (docs/legal-notes.md).
   This only WARNS. It never blocks or dials: callers dial on their own phones.

   A state with more than one time zone uses the zone most of its people live in, and the
   warning says so, so the caller can double-check. */

export const STATE_ZONES = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles",
  CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis",
  IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago",
  OH: "America/New_York", OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver",
  VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York", WI: "America/Chicago",
  WY: "America/Denver", PR: "America/Puerto_Rico",
};

/* States split across time zones: the warning tells the caller to double-check. */
const SPLIT = new Set(["AK", "FL", "ID", "IN", "KS", "KY", "MI", "NE", "ND", "OR", "SD", "TN", "TX"]);

/* Calling window in minutes after local midnight, per state. Default is the federal 8 am-9 pm. */
const FEDERAL = { start: 8 * 60, end: 21 * 60 };
const STRICTER = {
  FL: { start: 8 * 60, end: 20 * 60, note: "Florida limits sales calls to 8 am-8 pm." },
  OK: { start: 8 * 60, end: 20 * 60, note: "Oklahoma limits sales calls to 8 am-8 pm." },
  MD: { start: 8 * 60, end: 20 * 60, note: "Maryland limits sales calls to 8 am-8 pm." },
  WA: { start: 8 * 60, end: 20 * 60, note: "Washington limits sales calls to 8 am-8 pm." },
  TX: { start: 9 * 60, end: 21 * 60, sundayStart: 12 * 60, note: "Texas allows sales calls 9 am-9 pm, and noon-9 pm on Sundays." },
};

export const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};
export const STATES = Object.keys(STATE_ZONES);
export const validState = (s) => typeof s === "string" && Object.hasOwn(STATE_ZONES, s);

const fmtClock = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

const parts = (zone, ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), weekday: p.weekday };
};

/* { state, zone, localTime, ok, level: "ok"|"warn"|"unknown", message, rule } for calling now. */
export function callTimeCheck(state, nowMs = Date.now()) {
  if (!validState(state)) {
    return {
      state: null, zone: null, localTime: null, ok: null, level: "unknown",
      message: "Add the business's state to see its local time. Only call between 8 am and 9 pm their time.",
    };
  }
  const zone = STATE_ZONES[state];
  const { minutes, weekday } = parts(zone, nowMs);
  const rule = STRICTER[state] || FEDERAL;
  const start = weekday === "Sun" && rule.sundayStart ? rule.sundayStart : rule.start;
  const inWindow = minutes >= start && minutes < rule.end;
  const localTime = fmtClock(minutes);
  const split = SPLIT.has(state) ? ` ${state} spans more than one time zone, so double-check their city.` : "";
  const window = `${fmtClock(start)}-${fmtClock(rule.end)}`;
  let message;
  if (!inWindow) message = `It's ${localTime} for them. Don't call now: calls are only allowed ${window} their time.${split}`;
  else if (weekday === "Sun") message = `It's ${localTime} on a Sunday for them. Some states restrict Sunday sales calls; a weekday is safer.${split}`;
  else if (rule.end - minutes <= 30) message = `It's ${localTime} for them, close to the ${fmtClock(rule.end)} cut-off. Keep it short or call tomorrow.${split}`;
  else message = `It's ${localTime} for them.${split}`;
  const level = !inWindow || weekday === "Sun" || rule.end - minutes <= 30 ? "warn" : "ok";
  return { state, zone, localTime, ok: inWindow, level, message, rule: rule.note || "Federal rule: 8 am-9 pm their time." };
}
