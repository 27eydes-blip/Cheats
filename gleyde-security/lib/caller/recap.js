/* The Monday recap's one improvement tip. Rule-based and honest: it only ever points at
   the caller's own numbers from that week, never at made-up statistics. Pure function. */
import { windowLabel } from "./time.js";

/* w: { calls, conversations, checks, audits, followupsDone, followupsOnTime, practice },
   best: [{ start }] the caller's best calling windows (may be empty). */
export function improvementTip(w, best = []) {
  if (w.followupsDone >= 2 && w.followupsOnTime / w.followupsDone < 0.8) {
    const late = w.followupsDone - w.followupsOnTime;
    return `${late} of your ${w.followupsDone} follow-ups were late. Try working the Follow-ups list first thing each morning, before new calls.`;
  }
  if (w.calls >= 10 && w.conversations / w.calls < 0.25 && best.length) {
    return `You reach people most often around ${windowLabel(best[0].start)}. Try putting more of your calls in that window.`;
  }
  if (w.checks >= 2 && w.audits === 0) {
    return "After you walk an owner through their top three findings, ask plainly for the next step: \"Would a short walkthrough of how to fix these be useful?\"";
  }
  if (w.conversations >= 5 && w.checks === 0) {
    return "When a conversation is going well, ask if they'd like the free check while you're on the phone. Only a clear yes counts.";
  }
  if (w.calls === 0) {
    return "A fresh week. Start with your follow-ups, then aim for a few real conversations each day.";
  }
  if (!w.practice) {
    return "Try one practice call this week. Five minutes on objections makes the real ones easier.";
  }
  return "Keep doing what worked: clear openings, a clear yes before any check, and one concrete next step on every call.";
}
