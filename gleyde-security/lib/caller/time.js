/* "Today" for the team. Days are counted in one team time zone (CALLER_TIMEZONE,
   default America/New_York) so a call logged at 11 pm doesn't land on tomorrow. */

export function teamZone(env) {
  const tz = String(env?.CALLER_TIMEZONE || "America/New_York");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "America/New_York";
  }
}

/* YYYY-MM-DD for `ms` in time zone `tz`. */
export function dayIn(tz, ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/* Adds whole days to a YYYY-MM-DD string. */
export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 Sun .. 6 Sat

/* Monday of the week containing `day`. */
export function weekStart(day) {
  const wd = weekday(day);
  return addDays(day, wd === 0 ? -6 : 1 - wd);
}

/* Consecutive days with at least one conversation, ending today (or yesterday, so the
   streak doesn't look broken first thing in the morning). Weekends never break a streak. */
export function streak(activeDays, today) {
  const set = new Set(activeDays);
  let day = set.has(today) ? today : addDays(today, -1);
  let count = 0;
  for (let i = 0; i < 400; i++) {
    if (set.has(day)) count++;
    else if (weekday(day) !== 0 && weekday(day) !== 6) break;
    day = addDays(day, -1);
  }
  return count;
}

/* Hour of day (0-23) and minutes since midnight for `ms` in `tz`. One formatter per zone. */
const hourFormats = new Map();
export function clockIn(tz, ms = Date.now()) {
  let f = hourFormats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    hourFormats.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return { hour, minutes: hour * 60 + Number(p.minute) };
}

export const isMonday = (day) => weekday(day) === 1;

/* Longest run of consecutive active days (weekends never break it, as with `streak`). */
export function longestStreak(activeDays) {
  const days = [...new Set(activeDays)].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of days) {
    if (prev) {
      let gap = addDays(prev, 1);
      while (gap < d && (weekday(gap) === 0 || weekday(gap) === 6)) gap = addDays(gap, 1);
      run = gap === d ? run + 1 : 1;
    } else run = 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

/* "10am-12pm" for a two-hour bucket starting at `h`. */
export function windowLabel(h) {
  const f = (x) => {
    const hh = x % 24;
    return `${hh % 12 === 0 ? 12 : hh % 12}${hh < 12 ? "am" : "pm"}`;
  };
  return `${f(h)}–${f(h + 2)}`;
}
