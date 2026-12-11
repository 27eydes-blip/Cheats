// Gleyde Marketing: every business value you may want to change lives here.
// Prices, payout split, calling hours, meeting length, goals. Nothing in the HTML hardcodes these.
// Edit, commit, deploy. (Secrets never go here: see README "Environment variables".)

export const BRAND = {
  company: 'Gleyde Technologies, LLC',
  division: 'Gleyde Marketing',
  contactEmail: 'info@gleydetechnologies.com', // the public address shown on the site, reports and emails
  // where the site sends its own notices (new leads, messages, bookings). Not shown to the public.
  teamInbox: ['info@gleydetechnologies.com', 'gleydetech@gmail.com'],
  siteUrl: 'https://marketing.gleyde.com', // overridden by env.SITE_URL when set
  presenters: ['Sam Eyde III', 'Tristan Kerr'],
  // both founders get the notice (and calendar invite) for every meeting booked on the website
  presenterEmails: ['sameyde@gleydetechnologies.com', 'tristankerr@gleydetechnologies.com'],
};

// Phase 2: the three packages shown on every report. Monthly retainer plus one-time setup, in US dollars.
// Matches the offer sheet (December 2026). Every plan has a 3-month minimum. Change the numbers here only. Set a value to null to show "Custom quote".
export const PACKAGES = [
  {
    id: 'starter',
    name: 'Starter',
    setup: 500,
    monthly: 1000,
    summary: 'Get the basics right, then keep them right.',
    includes: [
      'At setup: website fixes so search and AI tools can read your site',
      'At setup: business details marked up in a format machines understand',
      'At setup: Google Business Profile cleanup',
      'Every month: we re-run your AI visibility check and fix what slipped',
      'Every month: Google profile kept current (hours, services, photos, posts)',
      'Every month: a report of what we did and what changed',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    setup: 1000,
    monthly: 2000,
    summary: 'Everything in Starter, plus answers to your customers\u2019 questions and a steady flow of reviews.',
    includes: [
      'Everything in Starter',
      'At setup: listing cleanup across the directories AI tools read',
      'At setup: review request system set up for your customers',
      'Every month: new FAQ and service pages for the questions people ask',
      'Every month: review requests go out, so new reviews keep coming in',
      'Every month: listings watched and corrected when they drift',
    ],
  },
  {
    id: 'domination',
    name: 'Domination',
    setup: 1500,
    monthly: 3000,
    summary: 'Everything in Growth, plus fresh content and close tracking, for businesses that want to lead their area.',
    includes: [
      'Everything in Growth',
      'At setup: tracking for the questions your customers ask AI',
      'Every month: fresh content published for you',
      'Every month: we watch what ChatGPT, Google AI and Perplexity say about you',
      'Weekly reports instead of monthly',
    ],
  },
];

// Phase 3: payout split per closed deal, in percent of the deal amount entered by an admin.
// DRAFT: pending the written agreement between the partners. Must add up to 100.
export const PAYOUT_SPLIT = {
  draft: true,
  note: 'DRAFT split, pending the written partner agreement. Not a promise of payment.',
  shares: [
    { role: 'auditor', label: 'Auditor', pct: 30 },
    { role: 'caller', label: 'Caller', pct: 20 },
    { role: 'sam', label: 'Sam Eyde III', pct: 25, email: 'sam' },
    { role: 'tristan', label: 'Tristan Kerr', pct: 25, email: 'tristan' },
  ],
};

// Meetings: the 15-minute online walkthrough.
export const MEETINGS = {
  // the presenters' time zone: availability is entered in it, and the team's days and weeks follow it
  timezone: 'America/Chicago',
  lengthMin: 15,
  slotStepMin: 30, // slots start every 30 minutes, leaving a buffer
  // 'all': a slot is open only when every admin is free (Sam and Tristan present together).
  //        An admin who has not entered any weekly hours yet is left out until they do.
  // 'any': a slot is open when at least one admin is free.
  requires: 'all',
  daysAhead: 21,
  // Open hours used until an admin saves their own weekly availability in the Command Center
  // (Calendar page). Weekdays: 0 = Sunday. Times are minutes after midnight in `timezone`.
  // Tristan, Dec 2026: weekdays 5 pm to 9 pm Eastern, which is 4 pm to 8 pm in `timezone` (Central).
  defaultHours: { weekdays: [1, 2, 3, 4, 5], startMin: 16 * 60, endMin: 20 * 60 },
  minNoticeHours: 48, // a call must be booked at least 48 hours ahead
  // Video link for confirmations. When env.MEETING_VIDEO_URL is set, it is used for every meeting.
  // Otherwise each meeting gets its own private Jitsi room (free, no account needed).
  jitsiBase: 'https://meet.jit.si/GleydeMarketing-',
};

// Callers: goals and gamification.
export const CALLER_GOALS = {
  dailyCalls: 60,
  dailyConversations: 10,
  weeklyMeetings: 5,
  leadLockMinutes: 10, // a lead on a caller's screen is hidden from other callers this long
};

// Compliance. Federal rule (FTC Telemarketing Sales Rule, FCC/TCPA): no calls before 8 am or after
// 9 pm in the called party's local time. Some states are stricter. These overrides are a DRAFT
// starting point: confirm them with counsel before relying on them, and check again yearly.
export const CALLING_HOURS = {
  default: { start: 8, end: 21 },
  // [startHour, endHour] local time, 24h clock. sundayStart: earliest hour on Sundays.
  states: {
    FL: { start: 8, end: 20 },
    OK: { start: 8, end: 20 },
    MD: { start: 8, end: 20 },
    WA: { start: 8, end: 20 },
    TX: { start: 9, end: 21, sundayStart: 12 },
  },
};

// Audit scoring weights by category (sum 100). Each check inside a category has its own weight.
export const CATEGORY_WEIGHTS = {
  crawl: 25,
  schema: 20,
  content: 25,
  nap: 15,
  trust: 15,
};

// Public tool limits.
export const LIMITS = {
  auditsPerIpPer10Min: 5,
  auditsPerIpPerDay: 25,
  contactPerIpPerHour: 5,
  bookingsPerIpPerHour: 4,
  slotsPerIpPer10Min: 60,
  loginPerIpPer15Min: 10,
  maxPagesPerAudit: 8,
  fetchTimeoutMs: 8000,
  maxBodyBytes: 1_500_000,
  maxRedirects: 5,
};
