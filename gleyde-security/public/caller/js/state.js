/* Shared, in-memory only (nothing about leads is stored in the browser). */
export const state = {
  me: null, // { user, dailyGoal, outcomes, industries, today }
  lastCheck: null, // most recent check result this session, for the script's Results stage
  stale: new Set(), // views whose data should be reloaded next time they open
  shortcuts: true, // single-key shortcuts (WCAG 2.1.4: the caller can switch them off)
};

export function markStale(...views) {
  for (const v of views) state.stale.add(v);
}

/* Navigates to a view; app.js listens for hashchange and loads it. */
export function go(view) {
  if (location.hash === `#${view}`) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = view;
}

/* The lead being called right now (set from the queue or a lead card's phone link). */
export function setActiveLead(lead) {
  state.activeLead = lead || null;
  window.dispatchEvent(new CustomEvent("activelead"));
}

/* YYYY-MM-DD plus n days (dates from the server are in the team's time zone). */
export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
