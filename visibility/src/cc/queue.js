// Which lead a caller sees next on the Call tab. Tristan's rule (Dec 2026): one lead at a time, the
// one they are most likely to close. Pure scoring here; api.js loads the candidates and locks the winner.
//
// Order of what matters most:
// 1. a callback that is due (they asked us to call back)
// 2. leads we can legally call right now (inside the business's calling hours)
// 3. weaker AI visibility score on their free check (more to fix, easier pitch)
// 4. cities where we already booked or closed a client in this niche
// 5. fresh leads before ones that keep not answering
export const QUEUE_WEIGHTS = {
  callbackDue: 1000,
  inHours: 300,
  outOfHours: -400,
  fresh: 60,
  perVisibilityPoint: 1, // (100 - score) points, so a 20/100 site gets 80
  unknownVisibility: 35, // no check run yet: about middle of the pack
  cityWin: 90,
  perNoAnswer: -45,
  talkedBefore: -25,
};

const cityKey = (l) => `${String(l.city || '').trim().toLowerCase()}|${String(l.state || '').trim().toUpperCase()}`;
export { cityKey };

// l: lead row (+ audit_score), w: callingWindow result, ctx: { now, winCities: Set of cityKey }
export function scoreLead(l, w, ctx) {
  const W = QUEUE_WEIGHTS;
  const why = [];
  let s = 0;
  if (l.status === 'Callback' && l.callback_at && l.callback_at <= ctx.now + 15 * 60e3) { s += W.callbackDue; why.push('Callback due'); }
  if (w.ok) s += W.inHours;
  else if (!w.unknown) { s += W.outOfHours; why.push('Outside their calling hours right now'); }
  if (l.audit_score != null) {
    s += (100 - Math.max(0, Math.min(100, l.audit_score))) * W.perVisibilityPoint;
    if (l.audit_score < 50) why.push(`Weak AI visibility (${l.audit_score}/100)`);
  } else s += W.unknownVisibility;
  if (ctx.winCities && ctx.winCities.has(cityKey(l))) { s += W.cityWin; why.push(`We already have a client meeting in ${l.city}`); }
  if (l.status === 'New' && !l.call_count) { s += W.fresh; why.push('Never called'); }
  if (l.status === 'No Answer') { s += W.perNoAnswer * Math.max(1, l.call_count || 1); why.push(`${l.call_count || 1} call${(l.call_count || 1) === 1 ? '' : 's'} with no answer`); }
  if (l.status === 'Called') { s += W.talkedBefore; why.push('Talked before, said not now'); }
  return { score: Math.round(s), why };
}

// what the caller must fill in for each result (checked on the server and shown in the form).
// Tristan, 2026-12-18: the Log the call boxes (who, role, email, notes) are optional for every
// result; only Meeting booked asks for more (its own form, MEETINGS.closingBrief in config.js).
// A callback still needs its time.
export const REQUIRED_FOR = {
  callback: ['callbackAt'],
};
