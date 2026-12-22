// Gleyde Marketing: every business value you may want to change lives here.
// Prices, caller commission, calling hours, meeting length, goals. Nothing in the HTML hardcodes these.
// Edit, commit, deploy. (Secrets never go here: see README "Environment variables".)

// The team's Discord. The invite is sent only to signed-in Command Center users (never in the public pages).
// Leave discordUrl empty to hide the Join card.
export const TEAM_CHAT = {
  discordUrl: 'https://discord.gg/n24ZpGrdvw',
};

export const BRAND = {
  company: 'Gleyde Technologies, LLC',
  division: 'Gleyde Marketing',
  contactEmail: 'info@gleydetechnologies.com', // the public address shown on the site, reports and emails
  // where the site sends its own notices (new leads, messages, bookings). Not shown to the public.
  teamInbox: ['info@gleydetechnologies.com', 'gleydetech@gmail.com'],
  siteUrl: 'https://gleydemarketing.com', // overridden by env.SITE_URL when set
  presenters: ['Sam Eyde III', 'Tristan Kerr'],
  // Tristan and Sam (2026-12-17): prospect-facing copy says "our team", not the founders' names
  meetingWith: 'our team',
  // the founders' own addresses (their Command Center logins)
  presenterEmails: ['sameyde@gleydetechnologies.com', 'tristankerr@gleydetechnologies.com'],
  // Tristan (2026-12-15): info@ is the founders' joint inbox. Any email the site would send to a founder's
  // own address goes here instead (email.js does the swap), except booked-meeting invites and
  // account-security emails (password reset), which pass ownersDirect.
  ownersInbox: 'info@gleydetechnologies.com',
  // every booked meeting (by an owner, a caller or a business on the website) is sent to all three, with
  // info@ as the organizer (host) and both founders as co-host (CHAIR) attendees on the calendar invite
  meetingHost: 'info@gleydetechnologies.com',
  meetingTeam: ['info@gleydetechnologies.com', 'tristankerr@gleydetechnologies.com', 'sameyde@gleydetechnologies.com'],
  // The business line callers leave on voicemails, for example '(517) 555-0100'. Empty until the business
  // has one (the phone line is on hold, Dec 19 2026). While it is empty the voicemail gives no number at
  // all: a caller's own cell is never read out, because that callback is lost when the caller stops calling.
  callbackPhone: '',
};

// Phase 2: the three packages shown on every report. Monthly retainer plus one-time setup, in US dollars.
// Matches the offer sheet (December 2026). Tristan, 2026-12-18: setup is $500 on every plan; regular monthly
// prices $750 / $1,500 / $2,500, with the New Year rate below until Jan 31, 2027. Plans have no minimum term (Tristan, 2026-12-14). Change the numbers here only. Set a value to null to show "Custom quote".
export const PACKAGES = [
  {
    id: 'starter',
    name: 'Starter',
    setup: 500,
    monthly: 750,
    summary: 'We get the basics right, then keep them right every month.',
    includes: [
      'At setup: a full 32-point audit of your website, reviewed by a person',
      'At setup: website fixes so search and AI tools can read every page',
      'At setup: your business facts labeled in the format machines read',
      'At setup: Google Business Profile cleanup: categories, services, hours, photos and description',
      'Every month: we re-run the full check and fix whatever slipped',
      'Every month: Google profile kept current: hours, services, photos and posts',
      'Every month: a plain-English report of what we did and what changed',
      // every plan (Dec 21 2026): a short by-hand AI answer check, so no client's report says "not checked"
      'Every month: we ask ChatGPT and Google AI three questions your customers ask, and show you the answers',
      'Every month: email access to our team whenever you have a question',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    setup: 500,
    monthly: 1500,
    summary: 'Everything in Starter, plus pages that answer your customers\u2019 questions, a steady flow of reviews and a monthly call.',
    includes: [
      'Everything in Starter',
      'At setup: name, address and phone matched on Google, Apple, Bing, Yelp and key directories',
      'At setup: a review request system set up for your customers, within each platform\u2019s rules',
      'Every month: new FAQ and service pages, written by us, for the questions people ask',
      'Every month: review requests go out to your customers, and we reply to every review',
      'Every month: listings watched and corrected when they drift',
      'Every month: a call with our team to go through your report',
    ],
  },
  {
    id: 'domination',
    name: 'Domination',
    setup: 500,
    monthly: 2500,
    summary: 'Everything in Growth, plus fresh content, close tracking and weekly reports, for businesses that want to lead their area.',
    includes: [
      'Everything in Growth',
      'At setup: tracking set up for the questions your customers ask AI',
      'Every month: fresh content written and published for you',
      'Every month: we check what ChatGPT, Google AI and Perplexity say about you, and log it',
      'Every month: a look at how you compare with your top local competitors in those answers',
      'Weekly reports instead of monthly',
      'Every month: your change requests go to the front of the line',
    ],
  },
];

// New Year rate (Tristan, 2026-12-18). The plans keep their full monthly price above; clients who sign
// before `endsAt` pay these monthly prices instead, locked in for as long as they stay. The offer really
// ends then: after `endsAt` the site, report, call script and new deals on /team all go back to the
// full price on their own (src/worker.js removes the offer from the home page). Setup is unchanged.
// Never call this a "founding" rate.
export const NEW_YEAR_RATE = {
  name: 'New Year rate',
  endsLabel: 'January 31, 2027',
  endsAt: Date.UTC(2027, 1, 1, 5), // Feb 1, 2027 00:00 Eastern: the end of Jan 31 in Michigan
  monthly: { starter: 500, growth: 1000, domination: 2000 },
};
export const newYearRateOn = (now = Date.now()) => now < NEW_YEAR_RATE.endsAt;
// whole days left to sign at the New Year rate, counted on the Eastern (Michigan) calendar: 0 on Jan 31
const easternDay = (t) => Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t))}T00:00:00Z`);
export const newYearDaysLeft = (now = Date.now()) => (newYearRateOn(now) ? Math.round((easternDay(NEW_YEAR_RATE.endsAt - 1) - easternDay(now)) / 86400000) : null);
// what a client who signs now pays each month for a package
export const monthlyNow = (pkg, now = Date.now()) => (newYearRateOn(now) && NEW_YEAR_RATE.monthly[pkg.id] != null ? NEW_YEAR_RATE.monthly[pkg.id] : pkg.monthly);
// Paying ahead (Tristan, 2026-12-22: the offer from February 1): a client who pays `months` at a time takes
// `pct` off the regular monthly price. It starts when the New Year rate ends, and the two never combine.
// Refunds when a paid period ends early: Section 6.9 of the agreement (public/agreement).
export const PAY_AHEAD = { pct: 10, months: [3, 12], from: NEW_YEAR_RATE.endsAt };
export const payAheadOn = (now = Date.now()) => now >= PAY_AHEAD.from;
// While the New Year rate is on, one line for prospect emails (free check results, booking
// confirmations, meeting reminders) that says when it ends and how many days are left; '' from Feb 1.
export function newYearLine(now = Date.now()) {
  const days = newYearDaysLeft(now);
  if (days == null) return '';
  const from = Math.min(...PACKAGES.map((p) => monthlyNow(p, now)).filter(Number.isFinite));
  const left = days === 0 ? 'last day today' : `${days} day${days === 1 ? '' : 's'} left`;
  return `${NEW_YEAR_RATE.name}: plans from $${from.toLocaleString('en-US')} a month if you sign by ${NEW_YEAR_RATE.endsLabel} (${left}), and you keep that rate for as long as you stay with us.`;
}

// Caller commission (Tristan, Dec 2026). The caller who booked the meeting earns setupPct of the
// setup fee and monthlyPct of each of the client's first `months` monthly payments. Each part is
// owed once the client's matching payment comes in. Owners can set other rates for one caller on
// the Team page; a deal keeps the rates it was recorded with.
// minPct/maxPct (Tristan, Dec 15 2026): commission runs from 25% to 40%, default 25%. Owners see the
// range; callers only ever see their own rate.
export const CALLER_COMMISSION = { setupPct: 25, monthlyPct: 25, months: 3, minPct: 25, maxPct: 40 };

// Stripe: clients pay a payment link (setup fee once + the monthly price as a subscription).
// thanksPath: where Stripe sends the client after paying.
// holdDays: the monthly subscription waits this long (Stripe's maximum trial, 2 years) unless an owner
// presses "Start billing" on Payouts first. Billing is meant to start by that button, never on its own.
export const STRIPE = { currency: 'usd', thanksPath: '/?paid=1', holdDays: 730 };
// Client agreement (Tristan, Dec 20 2026): every Stripe payment link makes the client tick "I agree" to the
// Client Service Agreement before paying (no DocuSign). The page lives at public/agreement/index.html.
// Change version whenever the agreement text changes, so each deal records which version the client accepted.
export const AGREEMENT = { path: '/agreement/', version: '2026-12-22-v4' };

// Owners' Money tab (Tristan, Dec 2026). Only Sam and Tristan see it.
// stripeFee: an ESTIMATE of Stripe's card fee per payment (the standard US card rate). Bank (ACH)
//   payments cost less. Check real fees in Stripe (Balances).
// ownerPay: Tristan (Dec 14 2026): each owner takes this percent of EVERY client payment (setup and
//   monthly), counted on the full amount the client paid. The caller's commission (CALLER_COMMISSION, or the
//   caller's own rate) also comes off; whatever is left goes to the business bank account, which pays
//   Stripe fees and expenses. Owners are matched to these names (case does not matter).
export const OWNER_MONEY = {
  stripeFee: { pct: 2.9, fixedCents: 30 },
  ownerPay: [{ name: 'Sam Eyde III', pct: 10 }, { name: 'Tristan Kerr', pct: 10 }],
  // the choices for an expense's category on the Money tab
  expenseCategories: ['Software and tools', 'Phone and calling', 'Legal and accounting', 'Marketing', 'Leads and data', 'Fees and taxes', 'Equipment', 'Other'],
};

// Owners' Tax page (/tax, Tristan, Dec 19 2026). Planning help for the owners and their CPA, not tax advice;
// nothing is filed from the site. Gleyde Technologies, LLC is the taxpayer; the page covers Gleyde Marketing only.
// profile: the starting facts; owners change them on the Tax page (saved in D1, table tax_settings).
//   ownership: who owns the LLC, with the date each split started. One member = a single-member LLC
//   (the owner reports it on their own return, Schedule C); two or more = a partnership (Form 1065 + K-1s).
//   Tristan (Dec 19 2026): Sam owns 100% today; a 51/49 split with Tristan is being worked on.
// setAsidePct: share of taxable earnings to keep for taxes (federal + self-employment + Michigan).
//   Tristan's rule (Dec 19 2026): 40% of profit goes to a separate tax savings account every month, from the
//   start and for good. It is more than the tax at most profit levels; what is left after taxes is a cushion.
// form1099: a contractor paid this much or more in a calendar year (payments made in 2026 or later) gets a
//   1099-NEC, and a W-9 must be on file before the payout that reaches it (Tristan, Dec 15 2026). Callers are
//   paid by Zelle, which sends no tax forms, so the LLC sends them. backupPct: withholding without a W-9.
export const TAX = {
  profile: {
    legalName: 'Gleyde Technologies, LLC',
    division: 'Gleyde Marketing',
    michiganEntity: '900312669',
    formedOn: '2026-11-20',
    ein: '',
    accountingMethod: 'Cash',
    businessAddress: '2501 Coolidge Road, Suite 501, East Lansing, MI 48823 (registered office)',
    eastLansingOffice: 'unknown', // 'yes' | 'no' | 'unknown': does work happen at the East Lansing address?
    cpaName: '', cpaEmail: '', cpaPhone: '',
    taxMoneyKept: '',
    setAsidePct: 40,
    ownership: [{ from: '2026-11-20', members: [{ name: 'Sam Eyde III', pct: 100 }] }],
  },
  form1099: { thresholdCents: 200000, backupPct: 24, warnWithinCents: 50000 },
  entityTypes: ['Individual or sole proprietor', 'Single-member LLC', 'LLC (partnership)', 'LLC (S or C corporation)', 'Corporation', 'Other'],
  paymentKinds: { federal: 'Federal (1040-ES)', michigan: 'Michigan (MI-1040ES)', city: 'City income tax' },
};

// The owners' weekly numbers email (Tristan, 2026-12-17): a week's dials, conversations, meetings booked
// and held, closes and money in, sent to the owners only (never callers).
// Tristan (2026-12-17): it goes to info@ and both founders' own addresses (ownersDirect keeps email.js
// from swapping the founders' addresses for the joint inbox).
// Tristan (2026-12-19): no automatic reports. It is sent only when an owner presses "Email the numbers"
// on the owners' Home page. The week is Monday to Sunday in MEETINGS.timezone.
export const WEEKLY_REPORT = {
  to: ['info@gleydetechnologies.com', 'tristankerr@gleydetechnologies.com', 'sameyde@gleydetechnologies.com'],
  ownersDirect: true,
};

// Meetings: the 15-minute online walkthrough.
export const MEETINGS = {
  // the presenters' time zone: availability is entered in it, and the team's days and weeks follow it
  timezone: 'America/New_York', // Eastern: every time in the Command Center shows in Eastern (EST, or EDT in summer)
  lengthMin: 15,
  slotStepMin: 30, // slots start every 30 minutes, leaving a buffer
  // 'all': a slot is open only when every admin is free (Sam and Tristan present together).
  //        An admin who has not entered any weekly hours yet is left out until they do.
  // 'any': a slot is open when at least one admin is free.
  // 'any' since Dec 22 2026: either owner can run the call alone, so one owner's daytime hours open times too.
  requires: 'any',
  daysAhead: 21,
  // Open hours used until an admin saves their own weekly availability in the Command Center
  // (Calendar page). Weekdays: 0 = Sunday. Times are minutes after midnight in `timezone`.
  // Tristan, Dec 2026: weekdays 5 pm to 9 pm Eastern.
  defaultHours: { weekdays: [1, 2, 3, 4, 5], startMin: 17 * 60, endMin: 21 * 60 },
  // A call must be booked at least this many hours ahead. 24 since Dec 21 2026 (was 48): a yes today can be
  // met tomorrow, while the interest is still warm. The website and /team read this number, so change it here only.
  minNoticeHours: 24,
  // Tristan, Dec 18 2026: no meetings on these days, every year, for anyone (website, callers and
  // owners). Month-day in `timezone`: Christmas Eve, Christmas, New Year's Eve, New Year's Day.
  closedDays: ['12-24', '12-25', '12-31', '01-01'],
  // Tristan, Dec 2026: owners (Sam and Tristan) booking from the Command Center can pick any
  // 30-minute slot, 24 hours a day, 7 days a week, with no notice period. Callers and the public
  // website keep the hours and the notice (minNoticeHours) above.
  ownerBooking: { slotStepMin: 30, minNoticeMinutes: 0 },
  // Video link for confirmations. When env.MEETING_VIDEO_URL is set, it is used for every meeting.
  // Otherwise each meeting gets its own private Jitsi room (free, no account needed).
  jitsiBase: 'https://meet.jit.si/GleydeMarketing-',
  // Tristan, Dec 18 2026: whoever books a meeting from /team (a caller, Sam or Tristan) fills in what
  // the owners need for the closing meeting. Every field here is required unless it says
  // required: false. type 'choice' = drop-down. Tristan trimmed the list the same day (no example
  // text in the boxes). Saved with the meeting (meetings.brief), shown on the Calendar and in the
  // owners' booking email.
  closingBrief: [
    { id: 'bestPhone', label: 'Best phone number for them', type: 'tel', max: 30 },
    { id: 'hook', label: 'Why they agreed to the meeting (what caught their interest)', type: 'textarea', max: 600 },
    { id: 'concerns', label: 'Concerns or objections they raised', type: 'textarea', max: 600, required: false },
    { id: 'interest', label: 'How interested did they sound?', type: 'choice', options: ['Very interested, ready to buy', 'Interested, wants to see more', 'Curious, not sold yet'] },
  ],
  // (the booking form's own notes box, "how the call went", is saved as the call note)
  // Questions Tristan removed: no longer asked, but answers already saved still show under these labels.
  closingBriefRetired: [
    { id: 'decisionMaker', label: 'Do they make the buying decision?' },
    { id: 'othersOnCall', label: 'Who else decides, and will they be on the meeting?' },
    { id: 'locations', label: 'How many locations?' },
    { id: 'mainService', label: 'The service they most want more customers for' },
    { id: 'getCustomersNow', label: 'How they get customers now' },
    { id: 'whoDoesMarketing', label: 'Who handles their website and marketing now' },
    { id: 'planTalk', label: 'Did price or a plan come up?' },
    { id: 'other', label: 'Anything else Sam and Tristan should know before the call' },
  ],
};

// Notes an owner sends after a held meeting that did not close (src/cc/followups.js; the words are in the
// Selling Plan). days: counted from the day of the meeting. The site only reminds; an owner sends each one.
export const FOLLOW_UPS = [
  { days: 0, label: 'the recap' },
  { days: 4, label: 'one useful finding' },
  { days: 10, label: 'the last check-in' },
];

// Callers: goals and gamification.
export const CALLER_GOALS = {
  dailyCalls: 50, // Tristan, Dec 2026
  dailyConversations: 10,
  weeklyMeetings: 5,
  leadLockMinutes: 10, // a lead on a caller's screen is hidden from other callers this long
};

// Caller terms (Dec 21 2026). The one-screen version of a contractor agreement: every caller ticks
// "I agree" to these points when they create an account, and a caller who signed up before a version sees
// them once at their next sign-in and cannot use /team until they agree (the server enforces it).
// The accepted version and time are saved on the account (users.terms_version, users.terms_at).
// Change `version` whenever a point changes, so everyone is asked again. Plain words on purpose: no rates
// and no range (a caller only ever sees their own rate, on their Home page). Not reviewed by a lawyer.
export const CALLER_TERMS = {
  version: '2026-12-21',
  points: [
    'You are 18 or older.',
    'You are an independent contractor, not an employee. You choose your own hours, use your own phone and handle your own taxes. There is no hourly pay.',
    'You are paid by commission only, at the rate shown on your Home page, for each client who signs up from a meeting you booked. Each part is owed when that client\u2019s matching payment comes in. If a client cancels, you are not paid for payments they never make.',
    'On every call you say your name and that you are calling for Gleyde Marketing, and you follow the call script. You never say a price, never promise rankings or results, and never say anything false or misleading.',
    'You call only the business numbers on your list, by hand, inside the calling hours the app shows. If anyone asks not to be called again, you tap Do not call right away and that number is never called again.',
    'What you see in the Command Center (businesses, notes and contact details) is for your calls here only.',
    'Your first calls should happen in your first 7 days. If they do not, your leads may go back to the pool and your account may be paused. Tell us if you need more time.',
    'You give us a completed IRS Form W-9 when we ask for it, so we can report what we pay you.',
  ],
};

// The first-week rule (Dec 21 2026): a caller should log a first call within firstCallDays of being
// approved. Nothing happens on its own: the owners' Home page lists who is past it, with a button to send
// a reminder and a link to pause the account (both ask first). Callers approved before `from` are counted
// from that day, so nobody was already late the day the rule started.
export const CALLER_RULES = {
  firstCallDays: 7,
  from: Date.UTC(2026, 11, 22, 5), // Dec 22, 2026 00:00 Eastern
  // owners see a warning when this share of logged calls (out of at least minCalls) reached a wrong number
  wrongNumbers: { warnPct: 10, minCalls: 100 },
};

// The caller leaderboard (Tristan, 2026-12-15): callers and owners see it; owners are never on it.
// Ranked by revenue produced, then meetings booked, then dials. Never shows commission or earnings.
export const LEADERBOARD = {
  defaultPeriod: 'month', // 'month' (1st to last day), 'week' (Monday to Sunday) or 'all'
  monthsBack: 12, // how many past months the picker offers
  weeksBack: 12,
  // Test accounts that only the owners may see. SHA-256 of the lower-case email, so the addresses
  // are not written in this public repo. Make one with: printf '%s' 'name@example.com' | sha256sum
  hiddenFromCallers: [
    '4ed2b6da9f7d1c331ea2059328ac7bf89086c9c54ccad39d3d676b2fe52a8621', // Tristan's test account (2026-12-15)
  ],
};

// Callers: levels, XP, ranks and badges (the game on the Call and Home screens).
// Each daily goal is a ladder: hit 10 dials and the next target becomes 25, then 50, and so on.
// Levels reset every day. XP and ranks are lifetime and never go down.
export const CALLER_GAME = {
  ladders: {
    dials: [10, 25, 50, 75, 100, 150, 200, 300],
    conversations: [2, 5, 10, 15, 20, 30],
    booked: [1, 2, 3, 5, 8],
  },
  xp: { dial: 1, conversation: 5, booked: 50, held: 25, closed: 100 },
  ranks: [
    { xp: 0, name: 'Rookie' },
    { xp: 250, name: 'Dialer' },
    { xp: 750, name: 'Connector' },
    { xp: 1500, name: 'Opener' },
    { xp: 3000, name: 'Booker' },
    { xp: 6000, name: 'Closer' },
    { xp: 12000, name: 'Rainmaker' },
    { xp: 25000, name: 'Legend' },
  ],
};

// The National Do Not Call Registry check (Tristan, Dec 22 2026; src/cc/registry.js). Owners load the FTC's
// full list for their area codes on Owner > Do not call. The first five area codes are free each year.
export const REGISTRY = {
  goodForDays: 31, // the federal rule: call from a list downloaded no more than 31 days ago
  remindDaysBefore: 7, // the owners' Home page asks for a new list this many days before the oldest runs out
  // While at least one list is current, new leads come only from area codes with a current list (and
  // toll-free numbers), so every number a caller gets has been checked. false = other area codes too, unchecked.
  onlyCheckedAreas: true,
  suggested: ['313', '248', '734', '586', '810'], // the five free ones to start with: metro Detroit and Flint
  minNumbers: 10000, // fewer than this in an area code means a cut-off file or a change list
  prefixesPerPart: 200, // how the browser splits the upload
  siteUrl: 'https://telemarketing.donotcall.gov/',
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

// Automatic leads. Once a month a GitHub job (.github/workflows/visibility-leads.yml) pulls the
// complete businesses (name, phone, website, city, state) in `area` for every niche below from Overture Maps (free open map data, overturemaps.org)
// into the lead pool. Every day at 8 AM Detroit time the Worker tops up each caller's To call list
// to `perCaller` new businesses from their niche's pool, nearest to `area.home` first, skipping the do-not-call list and any phone
// number already in the leads. A caller's niche must match a name below (any case) to get leads.
// `categories` are Overture taxonomy ids (taxonomy.primary).
export const LEAD_AUTOFILL = {
  // Tristan (2026-12-17): 50 at a time. Each person's list holds at most perCaller businesses nobody has
  // called yet. It is topped back up to perCaller after every call they log (and every morning, and when
  // they open Leads or Call), so there is still no daily limit, but never more than perCaller at once.
  // Called, no-answer and callback leads stay on the list as follow-ups on top of these.
  // Uncalled leads someone gives up (switching niche, deactivated) go back to the pool, not to a
  // "no caller" pile.
  perCaller: 50,
  // how many people (callers and owners) can work the same niche at once. Each still has a private
  // list: a business goes to one person only. Tristan 2026-12-15: 5.
  callersPerNiche: 5,
  // Tristan (Dec 2026): the whole US, about 1.2M complete businesses, so callers never run out. They are
  // handed out nearest to `home` first: Detroit metro, then Michigan, the Midwest and the East, and the
  // West Coast only after about 1M nearer ones. `states: null` means every state (and DC); a list such
  // as ['MI', 'OH'] limits the pull to those states.
  area: { name: 'United States, nearest to Detroit first', states: null, home: { name: 'Detroit', lat: 42.3314, lon: -83.0458 } },
  // Which states' businesses are handed to callers (Dec 21 2026): Michigan and the states around it, until a
  // telemarketing lawyer has looked at the other states' rules (some need a registration before calling in).
  // The pool still holds the whole country; this only limits what reaches a caller's list. null = every state.
  handOutStates: ['MI', 'OH', 'IN', 'IL', 'WI'],
  // inside each ring of this many miles from home, the best listings (Overture confidence) go first
  ringMiles: 10,
  // Tristan (2026-12-18): the account is on Workers Paid now. D1 Paid has no daily cap; it includes 50,000,000
  // row writes a month, then $1.00 per million. Each business added, changed or removed costs about 4 writes
  // (the row and its indexes). Tristan (2026-12-18): add 100,000 a day, nearest first; the job runs daily until
  // the pool reaches poolCap. The Worker enforces it per UTC day, so extra runs are safe.
  maxPerDay: 100000,
  // Tristan (2026-12-18): the most businesses the pool may ever hold: every complete US business in our niches,
  // rounded down to the nearest 100,000 (Overture 2026-12-16 release: 1,304,566). Once the pool holds this
  // many, the job stops: it no longer reads Overture or adds, changes or removes anything.
  poolCap: 1300000,
  // a lower ceiling for one UTC day: Dec 19 lands the pool on exactly 300,000 (Tristan 2026-12-18)
  poolCapByDay: { '2026-12-19': 300000 },
  // and never more than this many D1 row writes a day (counted from what D1 reports). Tristan 2026-12-18:
  // stay under 50% of Cloudflare's limits so callers can always do everything. 800,000 a day is at most
  // 24,800,000 a month, under half of the 50,000,000 the plan includes.
  maxWritesPerDay: 800000,
  // stop adding once the database is this big: half of the 5 GB stored the plan includes (a database can
  // hold 10 GB; the full US pool is about 390 MB)
  maxDbMB: 2500,
  minConfidence: 0.7,
  // the only job allowed to send businesses (GitHub Actions OIDC sign-in, checked in src/cc/autofill.js)
  github: { repository: '27eydes-blip/Cheats', workflow: '.github/workflows/visibility-leads.yml', audience: 'gleydemarketing-leads-sync' },
  credit: 'Business listings: Overture Maps Foundation (overturemaps.org), from Meta, Microsoft, Foursquare and other sources.',
  // Niche steering (Dec 21 2026).
  // recommended: true  one new customer is worth $1,000 or more to these businesses, so a monthly plan is
  //   an easier yes. They are listed first and marked for callers picking a niche.
  // hold: '...'        nobody can pick the niche and no new businesses in it are handed out. Set on the
  //   niches where the listed business phone is most often someone's personal cell (a cell on the national
  //   Do Not Call registry is presumed personal), until numbers are checked against the registry.
  //   Remove the line to open the niche again.
  niches: [
    { name: 'Dentists', recommended: true, categories: ['general_dentistry', 'dentist', 'dental_clinic', 'cosmetic_dentist', 'orthodontist', 'pediatric_dentist'] },
    { name: 'Chiropractors', recommended: true, categories: ['chiropractic', 'chiropractor'] },
    { name: 'Med spas', recommended: true, categories: ['medical_spa', 'med_spa', 'laser_hair_removal'] },
    { name: 'Plumbers', recommended: true, categories: ['plumbing', 'plumber', 'water_heater_installation_repair'] },
    { name: 'HVAC', recommended: true, categories: ['hvac_service', 'hvac_services', 'air_duct_cleaning_service'] },
    { name: 'Roofers', recommended: true, categories: ['roofing', 'roofer'] },
    { name: 'Electricians', recommended: true, categories: ['electrician'] },
    { name: 'Landscaping', hold: 'On hold: the listed phone is often a personal cell', categories: ['landscaping', 'lawn_service', 'tree_services', 'gardener'] },
    { name: 'Contractors', recommended: true, categories: ['contractor', 'general_contractor', 'home_improvement', 'remodeling', 'foundation_repair'] },
    { name: 'Painters', hold: 'On hold: the listed phone is often a personal cell', categories: ['painting'] },
    { name: 'Pest control', categories: ['pest_control_service', 'pest_control'] },
    { name: 'Cleaning', hold: 'On hold: the listed phone is often a personal cell', categories: ['home_cleaning', 'cleaning_service', 'carpet_cleaning', 'office_cleaning'] },
    { name: 'Auto repair', categories: ['automotive_repair', 'auto_body_shop', 'brake_service_and_repair', 'transmission_repair', 'tire_dealer_and_repair'] },
    { name: 'Towing', categories: ['towing_service'] },
    { name: 'Personal injury lawyers', categories: ['personal_injury_law'] },
    { name: 'Veterinarians', categories: ['veterinarian'] },
    { name: 'Gyms', categories: ['gym', 'fitness_trainer'] },
    { name: 'Hair salons', categories: ['hair_salon', 'beauty_salon'] },
    { name: 'Barbers', hold: 'On hold: the listed phone is often a personal cell', categories: ['barber'] },
    { name: 'Insurance agents', hold: 'On hold: the listed phone is often a personal cell', categories: ['insurance_agency'] },
    { name: 'Real estate agents', hold: 'On hold: the listed phone is often a personal cell', categories: ['real_estate_agent'] },
  ],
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
// How long a /team sign-in lasts. "Keep me signed in" (ticked by default on the sign-in form) keeps the
// browser signed in for keepSignedInDays, renewed each day the person opens /team, so someone who uses
// it at least once a month never has to sign in again. Unticked, the sign-in ends when the browser closes
// (and after `hours` at most). Signing out, changing a password or deactivating an account ends it at once.
export const SESSIONS = {
  hours: 12,
  keepSignedInDays: 30,
};

// 2-step sign-in for owners (src/cc/twostep.js): on top of the password, a 6-digit code from an
// authenticator app. Each owner turns it on for their own account under Password. A kept sign-in
// (SESSIONS.keepSignedInDays) is not asked for a code again until it ends.
export const TWO_STEP = {
  issuer: BRAND.division, // the name the authenticator app shows next to the code
  recoveryCodes: 10, // one-time codes for a lost phone, shown once when 2-step sign-in is turned on
  // Wrong codes for ONE account before sign-in with a code pauses: for 15 minutes, and for the rest of a
  // day. A wrong code means the password was right, so these are low and the owners get an alert.
  failsPer15Min: 5,
  failsPerDay: 20,
  // A new password ends the pause, so the account's owner is back in at once after "Forgot password".
  // Through an emailed link that works this many times a day: someone who can read the owner's email
  // must not be able to reset again and again to keep guessing codes. (A password changed while signed
  // in always ends it.)
  pauseClearsByEmailPerDay: 1,
  // codes typed while signed in (turning it on, turning it off, new recovery codes)
  triesPerUserPer15Min: 10,
  triesPerUserPerDay: 30,
};

// The free check from /team. Every check that runs uses one of the site's Google lookups
// (LIMITS.placesLookupsPerDay), which website visitors need too. Tristan (2026-12-17): owners only, so
// callers don't use it on every lead. Callers still see a report an owner (or the website) already
// made for that business. The public website check is not affected.
export const CALLER_CHECKS = {
  callersCanRun: false,
  // a report for the same website from the last reuseDays days is shown and reused instead of a new check
  reuseDays: 30,
};

// Reminder emails to the prospect before a booked walkthrough (Tristan, Dec 20 2026, after the first
// no-show). These are reminders for a meeting the prospect booked, not reports, so they run on a timer
// (the 10-minute cron in wrangler.jsonc). Every reminder has the Meet link and a "Pick a new time" link
// (/m/<token>) where the prospect can move or cancel the call with one click.
export const REMINDERS = {
  dayBeforeHours: 24, // first reminder: 24 hours before the start
  // ...but only when the meeting was booked at least this long before the start, so someone who just
  // got the confirmation email does not get a "tomorrow" reminder a few hours later
  dayBeforeMinBookedHours: 36,
  hourBeforeMinutes: 60, // second reminder: an hour before the start
  hourBeforeMinBookedHours: 3, // skipped when the call was booked less than 3 hours ahead
  // a prospect can move their own call this many times; after that the page asks them to reply by email
  maxReschedules: 3,
  // The morning of a meeting, the caller who booked it gets one email asking them to call the business to
  // confirm (Dec 21 2026 gaps review, after the first no-show). Sent once, at or after this hour Eastern,
  // only for meetings booked before that moment; a call that starts within two hours of it gets the note
  // at 6 PM the evening before. Callers only: owners run their own meetings, and website bookings have no
  // caller. The call itself is made by the person, by hand. null turns the note off.
  bookerMorningHour: 9,
  // the cron that sends them (must match a schedule in wrangler.jsonc "triggers")
  cron: '*/10 * * * *',
};

// Visitor counting on the public pages (src/traffic.js): our own count, with no cookies and no outside
// script. Owners see it on Owner > Overview. The privacy notice describes exactly this, so change the
// notice too if this changes.
export const TRAFFIC = {
  on: true,
  // one connection that loads more pages than this in a day is treated as a program and no longer counted
  maxViewsPerVisitorPerDay: 200,
  // A flood of page loads must not use up the database's write allowance, which calling depends on: each
  // running copy of the Worker stops counting after this many views in a day (far above real traffic).
  maxCountedPerDay: 5000,
  // daily counts older than this are deleted by the daily cron
  keepDays: 400,
};

export const LIMITS = {
  // Free checks on the public website per connection (IP) per day. Tristan (2026-12-17): limit it for
  // visitors; the owners (signed in to /team on that browser) have no limit. No short (per 10 minutes)
  // limit. Every check, owners' too, still counts toward placesLookupsPerDay below.
  auditsPerIpPerDay: 3,
  contactPerIpPerHour: 5,
  bookingsPerIpPerHour: 4,
  // the prospect's own "Pick a new time" page (/m/<token>): moves and cancels per connection per hour
  meetingChangesPerIpPerHour: 6,
  slotsPerIpPer10Min: 60,
  loginPerIpPer15Min: 10,
  signupPerIpPerHour: 5,
  forgotPerIpPerHour: 5,
  resetPerIpPerHour: 10,
  // Wrong passwords for ONE account, from every connection together, before sign-in to that account
  // pauses for 15 minutes. Stops password guessing spread over many connections. Kept well above
  // what a person mistyping would reach, so nobody can easily lock an owner out on purpose.
  loginFailsPerAccountPer15Min: 20,
  passwordChangesPerUserPerHour: 10,
  dncAddsPerUserPerHour: 60,
  // Site-wide daily caps on things strangers can trigger that send email from our domain (the email
  // plan allows 100 a day in total, and password reset and booking emails need room).
  signupsPerDay: 25,
  websiteBookingsPerDay: 30,
  resultEmailsPerDay: 30,
  contactMessagesPerDay: 40,
  maxPagesPerAudit: 8,
  // Google Places lookups (one per audit). 30 a day stays under Google's 1,000 free Text Search
  // Enterprise calls a month, so the reviews and Google-listing checks never create a bill.
  placesLookupsPerDay: 30,
  fetchTimeoutMs: 8000,
  maxBodyBytes: 1_500_000,
  maxRedirects: 5,
};

// The client's own numbers (Dec 21 2026 gaps review): what the business itself counts, typed in by an owner
// each month from the client's Google Business Profile or from the client. They open the monthly report,
// because a business owner judges the work by calls and customers, not by our scores. Nothing here is
// fetched or estimated: an empty box is simply left out of the report. Whole numbers only.
export const CLIENT_NUMBERS = [
  { id: 'calls', label: 'Phone calls from the Google listing', where: 'Google Business Profile > Performance > Calls' },
  { id: 'site_clicks', label: 'Website clicks from the Google listing', where: 'Google Business Profile > Performance > Website clicks' },
  { id: 'directions', label: 'Direction requests from the Google listing', where: 'Google Business Profile > Performance > Directions' },
  { id: 'reviews_total', label: 'Google reviews (total so far)', where: 'The review count shown on the Google listing' },
  { id: 'enquiries', label: 'New enquiries the business counted', where: 'Ask the client: calls, forms and messages from new customers' },
  { id: 'from_ai', label: 'New customers who said an AI app sent them', where: 'Ask the client what new customers answer to "How did you hear about us?"' },
];
export const CLIENT_NUMBER_MAX = 10_000_000;

// Client toolkit (owners only, /team > Clients): the free version. Tristan (2026-12-18): set up only what
// is completely free to run, so AI answer tracking is "paste mode" (an owner asks each AI app in its normal
// free app and pastes the answer; the server scores it), and nothing here calls a paid API.
export const CLIENT_TOOLKIT = {
  // AI apps we track, most to least important (Tristan, Dec 19 2026): this order is used everywhere they are
  // listed (the AI answers tab, Settings, reports). ask(q) opens the app with the question filled in, where
  // the app supports that.
  apps: {
    chatgpt: { name: 'ChatGPT', ask: 'https://chatgpt.com/?q=' },
    google: { name: 'Google AI Mode', ask: 'https://www.google.com/search?udm=50&q=' },
    gemini: { name: 'Gemini', ask: null }, // no link that fills in the question: copy and paste it
    claude: { name: 'Claude', ask: 'https://claude.ai/new?q=' },
    copilot: { name: 'Copilot', ask: 'https://copilot.microsoft.com/?q=' },
    perplexity: { name: 'Perplexity', ask: 'https://www.perplexity.ai/search?q=' },
  },
  // a new client starts with the three most used for finding local businesses (BrightLocal 2026 survey);
  // owners tick others per client in Settings
  defaultApps: ['chatgpt', 'google', 'gemini'],
  // starting questions for a new client ({niche}, {city}, {state}); owners can edit them per client
  questionTemplates: [
    'Who is the best {niche} in {city}, {state}?',
    'Can you recommend a trusted {niche} near {city}?',
    'Which {niche} in {city} has the best reviews?',
    'I need a {niche} in {city} today. Who should I call?',
    'What are the top rated {niche} businesses in {city}, {state}?',
    'Who is an affordable {niche} in {city}?',
    'Which {niche} near {city} do locals recommend?',
    'Is there a family-owned {niche} in {city}?',
    'Who is the most experienced {niche} in the {city} area?',
    'What {niche} in {city} would you recommend for a first-time customer?',
  ],
  maxQuestions: 25,
  maxCompetitors: 5,
  // the directories on the listings checklist. Google is checked automatically by the site check
  // (Google Places, within the free daily limit); the rest are checked by hand from these search links.
  listingSites: {
    google: { name: 'Google Business Profile', search: 'https://www.google.com/maps/search/' },
    bing: { name: 'Bing Places', search: 'https://www.bing.com/maps?q=' },
    apple: { name: 'Apple Maps', search: 'https://maps.apple.com/?q=' },
    facebook: { name: 'Facebook', search: 'https://www.facebook.com/search/pages/?q=' },
    yelp: { name: 'Yelp', search: 'https://www.yelp.com/search?find_desc=' },
  },
  // the listings check: a pasted listing link must be on one of these sites (subdomains count too)
  listingHosts: { bing: ['bing.com'], apple: ['apple.com'], facebook: ['facebook.com', 'fb.com', 'fb.me'], yelp: ['yelp.com'] },
  // speed and mobile check: Google PageSpeed (free; the key is the PAGESPEED_API_KEY secret). One check
  // runs it twice, for phones and for computers. Google allows 25,000 free checks a day.
  speedTimeoutMs: 55000,
  // No automatic re-check (Tristan, Dec 19 2026: no automatic reports). Owners run the website and speed
  // checks by hand on the client's Website tab; the Future tab's "Clients need" list reminds them each month.
  // Gemini answers fetched automatically through Google's Gemini API free tier (the GEMINI_API_KEY secret).
  // Free only when the key comes from Google AI Studio on a project WITHOUT billing turned on: then Google
  // cannot charge, it just refuses after its free daily limit (Search grounding is free up to 500 a day).
  // We stop at perDay, half of that, per Tristan's "stay under half the free limits" rule.
  gemini: { model: 'gemini-2.5-flash', perDay: 250, timeoutMs: 45000 },
  // client login (gleydemarketing.com/client): sign-in by an emailed one-time link sent to the client's contact email
  portal: { linkMinutes: 15, sessionDays: 30, linksPerIpPerHour: 5 },
  // starting tasks an owner can add with one press (Tasks tab); they can edit or delete them
  starterTasks: [
    'Record the starting numbers and AI answers before any work (ask each question three times, note the sources)',
    'Claim and correct the Google Business Profile',
    'Claim and correct Bing Places',
    'Claim and correct the Apple Maps listing (Apple Business)',
    'Correct the Facebook page details',
    'Claim and correct the Yelp listing',
    'Add business schema code to the website',
    'Add an FAQ section to the website',
    'Fix the top website check problems',
    'Fix the top speed problems on phones',
    'Start monthly review requests',
  ],
  maxTasks: 100,
  maxFaqs: 15,
  // schema.org type for the business schema code, by words in the niche (first match wins; else LocalBusiness)
  schemaTypes: [
    [/plumb/, 'Plumber'], [/electric/, 'Electrician'], [/roof/, 'RoofingContractor'], [/hvac|heating|cooling|air condition|furnace/, 'HVACBusiness'],
    [/dent|orthodont/, 'Dentist'], [/lawyer|attorney|law firm|legal/, 'Attorney'], [/auto repair|mechanic|car repair|auto shop/, 'AutoRepair'],
    [/locksmith/, 'Locksmith'], [/paint/, 'HousePainter'], [/landscap|lawn/, 'HomeAndConstructionBusiness'], [/contractor|remodel|construct|handyman/, 'GeneralContractor'],
    [/clean|maid|janitor/, 'HousekeepingService'], [/real estate|realtor/, 'RealEstateAgent'], [/insurance/, 'InsuranceAgency'], [/account|cpa|bookkeep|tax/, 'AccountingService'],
    [/salon|hair|barber/, 'HairSalon'], [/spa|massage/, 'DaySpa'], [/gym|fitness/, 'ExerciseGym'], [/vet|animal hospital/, 'VeterinaryCare'],
    [/chiropract|physical therap|clinic|doctor|physician|medical/, 'MedicalBusiness'], [/restaurant|cafe|diner|pizza|bakery/, 'Restaurant'], [/pest/, 'HomeAndConstructionBusiness'],
    [/moving|movers/, 'MovingCompany'], [/storage/, 'SelfStorage'], [/florist/, 'Florist'], [/pet groom|groom/, 'LocalBusiness'],
  ],
  // review request emails go out through Resend; its free plan sends 100 emails a day in total, so the
  // review requests keep under this many a day and leave room for the site's own emails
  reviewEmailsPerDay: 60,
  reviewBatchMax: 50,
  maxCustomersPerAdd: 200,
};
