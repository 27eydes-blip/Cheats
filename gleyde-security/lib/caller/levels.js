/* Levels and badges. Levels count only audits booked and real conversations, never dials.
   Badges reward honesty and follow-through: follow-ups done on time, a clean record (no
   complaints), honest practice calls and steady consistency. Pure functions, no I/O. */

export const LEVELS = [
  { id: "rookie", name: "Rookie", audits: 0, conversations: 0 },
  { id: "contender", name: "Contender", audits: 1, conversations: 25 },
  { id: "closer", name: "Closer", audits: 5, conversations: 100 },
  { id: "pro", name: "Pro", audits: 15, conversations: 300 },
  { id: "elite", name: "Elite", audits: 40, conversations: 750 },
];

/* Current level, the next one, and progress toward it (the slower of the two requirements). */
export function levelFor({ audits = 0, conversations = 0 } = {}) {
  let i = 0;
  while (i + 1 < LEVELS.length && audits >= LEVELS[i + 1].audits && conversations >= LEVELS[i + 1].conversations) i++;
  const level = LEVELS[i];
  const next = LEVELS[i + 1] || null;
  const progress = next
    ? Math.min(1, Math.min(audits / next.audits, conversations / next.conversations))
    : 1;
  return {
    id: level.id, name: level.name, rank: i + 1, of: LEVELS.length,
    next: next ? { name: next.name, audits: next.audits, conversations: next.conversations } : null,
    progress: Math.round(progress * 100) / 100,
  };
}

/* facts: { audits, conversations, followupsDone, followupsOnTime, complaints, complaints90,
            activeDays, longestStreak, honestPractice } */
export const BADGES = [
  {
    id: "first-audit", name: "First audit", about: "Booked your first paid audit.",
    progress: (f) => [f.audits, 1],
  },
  {
    id: "on-time", name: "On time", about: "Completed 10 follow-ups on or before the day you promised.",
    progress: (f) => [f.followupsOnTime, 10],
  },
  {
    id: "reliable", name: "Reliable", about: "At least 20 follow-ups, and 9 in 10 of them on time.",
    progress: (f) => (f.followupsDone >= 20 ? [f.followupsOnTime / f.followupsDone >= 0.9 ? 1 : 0, 1] : [f.followupsDone, 20]),
    unit: "follow-ups",
  },
  {
    id: "clean-record", name: "Clean record", about: "20 days of calling with no complaints in the last 90 days.",
    progress: (f) => (f.complaints90 > 0 ? [0, 20] : [f.activeDays, 20]),
    unit: "days",
  },
  {
    id: "honest-closer", name: "Honest closer", about: "5 audits booked with no complaints, ever.",
    progress: (f) => (f.complaints > 0 ? [0, 5] : [f.audits, 5]),
  },
  {
    id: "consistent", name: "Consistent", about: "Had real conversations 5 working days in a row.",
    progress: (f) => [f.longestStreak, 5],
  },
  {
    id: "practiced", name: "Practised", about: "Scored 8 or more for honesty in 3 practice sessions.",
    progress: (f) => [f.honestPractice, 3],
  },
];

export function badgesFor(facts) {
  const f = {
    audits: 0, conversations: 0, followupsDone: 0, followupsOnTime: 0, complaints: 0, complaints90: 0,
    activeDays: 0, longestStreak: 0, honestPractice: 0, ...facts,
  };
  return BADGES.map((b) => {
    const [have, need] = b.progress(f);
    const earned = have >= need;
    return { id: b.id, name: b.name, about: b.about, earned, have: Math.min(have, need), need };
  });
}
