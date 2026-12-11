// Gleyde Marketing: every business value you may want to change lives here.
// Prices, payout split, calling hours, meeting length, goals. Nothing in the HTML hardcodes these.
// Edit, commit, deploy. (Secrets never go here: see README "Environment variables".)

export const BRAND = {
  company: 'Gleyde Technologies, LLC',
  division: 'Gleyde Marketing',
  contactEmail: 'gleydetech@gmail.com', // G-L-E-Y-D-E-T-E-C-H
  siteUrl: 'https://visibility.gleyde.com', // overridden by env.SITE_URL when set
  presenters: ['Sam Eyde III', 'Tristan Kerr'],
};

// Phase 2: the three packages shown on every report. Monthly retainer plus one-time setup, in US dollars.
// Change the numbers here only. Set a value to null to show "Custom quote".
export const PACKAGES = [
  {
    id: 'starter',
    name: 'Starter',
    setup: 497,
    monthly: 397,
    summary: 'Fix the foundations so AI assistants and Google can read your business correctly.',
    includes: [
      'Robots.txt, sitemap and HTTPS clean-up',
      'LocalBusiness and Organization structured data',
      'Name, address and phone made identical everywhere on your site',
      'Google Business Profile review and clean-up',
      'Monthly one-page progress report',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    setup: 997,
    monthly: 797,
    summary: 'Everything in Starter, plus the content AI assistants quote when they answer.',
    includes: [
      'Everything in Starter',
      'A page for each main service, written answer-first',
      'FAQ page built from real customer questions, with FAQPage markup',
      'Service-area pages for the towns you actually serve',
      'Review request system (text and email templates)',
      'Monthly AI answer check: what ChatGPT, Perplexity and Gemini say about you',
    ],
  },
  {
    id: 'domination',
    name: 'Domination',
    setup: 1997,
    monthly: 1497,
    summary: 'Everything in Growth, plus citations and mentions across the trusted sites AI tools read.',
    includes: [
      'Everything in Growth',
      'Citation clean-up on the major directories and data aggregators',
      'Two new in-depth content pieces per month',
      'Local PR and mention outreach (chambers, associations, local news)',
      'Competitor gap review every quarter',
      'Priority support and a monthly video review call',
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
  daysAhead: 14,
  minNoticeHours: 2,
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
