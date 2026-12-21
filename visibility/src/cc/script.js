// The call script shown beside the caller screen (Call tab). docs/call-script.md explains why each
// part is there. Built for brand-new callers selling one thing: a free 15-minute video call with
// our team, booked on the Call tab calendar. Callers never say a price or name the owners
// (Tristan, Dec 18 2026): price depends on the work and is covered on the call. Callers don't run the free check (owners only,
// since Dec 2026), so nothing here mentions a check, a report or a finding about their website.
//
// Placeholders, filled in on screen from the lead and the caller's niche:
//   {business} {owner} {city} {caller}
//   {pro}       one business in the niche, e.g. "dentist"
//   {customers} who they serve, e.g. "patients"
//   {search}    what a customer asks an AI, e.g. "a dentist taking new patients"
//   {hook}      one niche-specific sentence on why AI answers matter to them
//   {question}  one niche-specific discovery question
//   {fromPrice} the lowest monthly plan price (kept for the API, not used in any line: callers don't say prices)
//   {callback}  how the voicemail ends: the business line when there is one (BRAND.callbackPhone in config.js),
//               otherwise a promise to try again. Never the caller's own cell number.
//
// What the research says (Gong's studies of millions of cold calls, and guides on calling small
// offices), and how this script uses it:
//   - Say who you are and why you are calling in the first breath: stating the reason roughly
//     doubles success. "Did I catch you at a bad time?" is the worst opener measured.
//   - Own that it is a cold call and ask for a little time ("permission-based" opener): about 5x
//     the success of "bad time?".
//   - Be specific to their trade (the niche hook) and invite them to ask ChatGPT live.
//   - Half of all objections are reflexive brush-offs ("not interested", "send me an email").
//     Agree, ask one easy question, then offer the smallest next step. Our "test drive" is free.
//   - At a front desk, do not pitch: ask for directions to the owner, honestly.
//   - Ask for the meeting with two specific times, then confirm the email before hanging up.
//   - Read the booking back (day, time, their first name, email) and wait for a spoken yes before
//     booking (Tristan, Dec 20 2026: a meeting booked with no name and no live yes was a no-show).
// Never promise rankings or that an AI will recommend them. Always name the company. Honour
// do-not-call requests at once.

import { PACKAGES, BRAND, monthlyNow } from "../config.js";

export const CALL_STEPS = [
  {
    h: "Before you dial (20 seconds)",
    tip: true,
    t: [
      "Check the pill on the lead card says OK to call.",
      "Look at the lead card for 10 seconds: what they do and their city. Never tell them you checked or tested their website.",
      "Have two real open times ready (tap Meeting booked to see them). Holidays can't be booked.",
      "Stand up and smile. People hear it.",
    ],
  },
  {
    h: "If the front desk answers",
    t: [
      "Hi, this is {caller} with Gleyde Marketing. I'm hoping you can point me in the right direction. Who looks after how {business} shows up online, like your website and Google listing? Is that the owner?",
      "Great, what's their first name? ... Are they around for a quick minute?",
    ],
  },
  {
    h: "If the front desk asks what it's about",
    t: [
      "Sure. More people now ask ChatGPT or Google's AI for {search} in {city}, and we help local businesses show up in those answers. I'd like a minute with the owner to see if a free 15-minute look is worth it. Is now OK, or when's the best time to catch them?",
    ],
  },
  {
    h: "If the owner is out",
    t: [
      "No problem. When's the best time to catch them? ... And what's their first name? ... Is there a better number to reach them on?",
      "Then log Callback with that time and their name. Thank them by name: front desks remember polite callers.",
    ],
  },
  {
    h: "Opener (the owner is on the line)",
    t: [
      "Hi {owner}, this is {caller} with Gleyde Marketing. I'll be honest, this is a cold call. Can I take 30 seconds to tell you why I called, and then you can tell me if it's worth talking?",
      "(Wait for a yes. Most people say \"go ahead\".)",
    ],
  },
  {
    h: "Why you called (the hook)",
    t: [
      "{hook}",
      "We're a small team that does the hands-on work so those AI tools can find and trust local businesses like {business}: your website, your Google listing, your reviews and your listings on other sites.",
      "Have you ever asked ChatGPT, or Google, who the best {pro} in {city} is?",
    ],
  },
  {
    h: "Try it live (only if they are curious)",
    t: [
      "Want to try it with me? Open ChatGPT on your phone and ask: \"Who's a good {pro} in {city}?\" ... What did it say?",
      "If they are named: \"Nice, then it's about keeping it that way and making sure the details are right.\" If not: \"That's exactly what the 15 minutes is for.\" AI answers change from day to day, so one answer is a snapshot, not a verdict.",
    ],
  },
  {
    h: "A quick question (then listen)",
    t: [
      "{question}",
      "Let them talk. Write what they say in the notes. Calls that book meetings are longer, not shorter.",
    ],
  },
  {
    h: "Book the 15 minutes (ask with two times)",
    t: [
      "Here's the easy next step. One of our team does a free 15-minute video call with you. They'll look at how {business} shows up on ChatGPT and Google with you, and what's worth fixing, even if you end up fixing it yourself. No pressure, and nobody will promise you rankings.",
      "I've got [first open time] or [second open time]. Which works better?",
      "Great. And who should our team ask for? What's your first name? (Get a real first name, not \"the owner\". If they won't give one, don't book: log Callback and try again.)",
      "What's the best email for the video link? ... (Read it back, letter by letter.) And the best number to reach you?",
      "Let me read it back so we're all set: that's [day] at [time] your time, with you, [first name], and the link goes to [email]. Does that work?",
      "(Wait for a clear yes. If you hear \"maybe\" or \"I'll try\", offer the other time. Only tick \"They said yes\" and press Submit after a real yes. The booking form also needs why they agreed and how interested they sounded.)",
      "Can you put it in your calendar now while I'm on the line? If anything comes up, just reply to the email and they'll move it.",
    ],
  },
  {
    h: "If it's a no",
    t: [
      "Two no's means no. \"No problem at all. If you ever want to look, everything is on gleydemarketing.com.\" Thank them and end the call. A friendly no today can be a yes in three months.",
    ],
  },
  {
    h: "Voicemail (under 20 seconds, only after a few tries)",
    t: [
      "Hi {owner}, this is {caller} with Gleyde Marketing. More people now ask AI assistants for {search} in {city}, and we help local businesses show up in those answers. I'd love 15 minutes to show you how. {callback} Thanks!",
      "(Don't leave your own cell number. A callback to a personal phone is lost the day you stop calling.)",
    ],
  },
  {
    h: "Never say",
    tip: true,
    t: [
      "Never promise rankings, page one, or that ChatGPT or Google will recommend them. Never say we work with or for Google or OpenAI. Never pretend to be a customer, to know the owner, or to be calling about their account. Never say you checked, tested or found a problem with their website.",
      "Never say a price, a plan or a deal. What it costs depends on what they want done, and that's covered on the 15-minute call. Never name the owners: say \"our team\".",
      "If anyone asks not to be called again: \"Sorry for the interruption, I'll take you off our list right now.\" Tap Do not call and end the call. No pitch, no \"but\".",
    ],
  },
];

// Tap-to-open answers for what callers hear most. Each one: agree, answer briefly, ask one
// question, offer the smallest next step. Ordered by how often callers will hear them.
export const OBJECTIONS = [
  {
    q: "\"Not interested.\"",
    a: [
      "Totally fair, I did call out of the blue. Can I ask, is that because you're busy enough right now, or because someone already handles your online stuff?",
      "Busy enough: \"Good problem to have. Most owners still want to know what AI says about them, since that's where new {customers} are starting to look. It's 15 minutes, free. [time] or [time]?\" Someone handles it: use the \"marketing guy\" answer.",
      "Second no: thank them, mention gleydemarketing.com, and end politely.",
    ],
  },
  {
    q: "\"Just send me an email.\" / \"Send me some info.\"",
    a: [
      "Happy to point you there. Everything is on gleydemarketing.com, including a sample report.",
      "Honestly, most owners find 15 minutes with our team quicker than reading. How about I hold [time], and if it doesn't look useful, just reply to the invite and cancel?",
      "Never promise an email you can't send.",
    ],
  },
  {
    q: "\"We already have a marketing guy / an agency / SEO.\"",
    a: [
      "That's great, then you already know this stuff matters. Out of curiosity, has your marketing person talked with you about what ChatGPT and Google's AI answers say about {business}?",
      "(Usually no. It's new.) \"Most haven't yet. The 15 minutes is a free second opinion you can pass straight to them. Want them on the call too?\"",
      "Never criticise their current provider.",
    ],
  },
  {
    q: "\"I'm busy right now.\" / \"I'm with a customer.\"",
    a: [
      "Got it, I'll let you go. When's better, later today or tomorrow morning?",
      "Log Callback with that exact time, then call at that time.",
    ],
  },
  {
    q: "\"How much does it cost?\"",
    a: [
      "Fair question. The 15-minute call is free. The price depends on what you'd want done, so our team goes over that with you on the call, and whether you need anything at all. [time] or [time]?",
      "Never say a number, even a range. If they push: \"I honestly couldn't tell you without knowing what you'd want done. That's exactly what the call is for.\"",
    ],
  },
  {
    q: "\"Who is this?\" / \"How did you get my number?\"",
    a: [
      "I'm {caller} with Gleyde Marketing. We help local businesses show up when people ask AI assistants who to call. Your number came from public business listings. If you'd rather not hear from us, I'll take you off our list right now.",
    ],
  },
  {
    q: "\"We get all our work from referrals.\"",
    a: [
      "That's the best kind of business. These days, even a referral usually looks you up before they call, and more of them ask an AI. If the answer is wrong or names someone else, that referral can go cold. The 15 minutes just shows you what they'd see. [time] or [time]?",
    ],
  },
  {
    q: "\"My customers don't use ChatGPT.\" / \"AI is a fad.\"",
    a: [
      "Could be, for your {customers}. The good news is the fixes are the same things that help regular Google search and your Google listing, so nothing is wasted either way. Worth 15 free minutes to see where you stand?",
    ],
  },
  {
    q: "\"We already show up / we're number one on Google.\"",
    a: [
      "Love that. Then the 15 minutes is about keeping it, and making sure the details AI gives out, like your hours and phone number, are right. Have you checked what it says about you lately?",
    ],
  },
  {
    q: "\"Call me in a few months.\"",
    a: [
      "Sure, I can do that. AI answers are changing fast, so would it hurt to see where you stand today in 15 free minutes, and then decide when to revisit?",
      "Still no: \"No problem, what month should I call?\" Log Callback with that date.",
    ],
  },
  {
    q: "\"We tried marketing before and got burned.\"",
    a: [
      "I'm sorry, that's frustrating, and you're right to be careful. That's why the first step is a free 15-minute call, and our team will tell you honestly if it's something you can fix yourself. Nothing to sign on the call, and our plans have no minimum term.",
      "Let our team explain the details on the call; don't guess.",
    ],
  },
  {
    q: "\"Can you guarantee I'll show up in ChatGPT?\"",
    a: [
      "No, and I'd be careful with anyone who says they can. The AI companies decide what to show, and answers change. What we promise is the work: the fixes done, checked and reported to you.",
    ],
  },
  {
    q: "\"I need to talk to my partner / spouse / manager.\"",
    a: [
      "Makes sense. Who else should be on the 15 minutes? Let's find a time that works for both of you. [time] or [time]?",
    ],
  },
  {
    q: "\"Take me off your list.\" / \"Don't call again.\"",
    a: [
      "Sorry for the interruption, I'll take you off our list right now. Tap Do not call. End the call. Nothing else.",
    ],
  },
];

// One entry per niche in LEAD_AUTOFILL.niches (src/config.js), keyed by the niche name in lower
// case, which is what lead.industry holds. test/cc.test.js fails if a niche is missing.
const n = (pro, customers, search, hook, question) => ({ pro, customers, search, hook, question });
export const NICHE_TALK = {
  dentists: n("dentist", "patients", "a dentist taking new patients",
    "When people move here or crack a tooth, more of them now ask ChatGPT or Google's AI \"who's a good dentist near me taking new patients?\", and the answer usually names just a few offices.",
    "Are you taking new patients right now? Which kind would you want more of: cleanings, implants, Invisalign?"),
  chiropractors: n("chiropractor", "patients", "a chiropractor",
    "When someone's back goes out, a lot of them now ask an AI \"who's a good chiropractor near me?\" before they ask a friend, and it names just a few practices.",
    "Where do most of your new patients come from today?"),
  "med spas": n("med spa", "clients", "a med spa for Botox or laser",
    "People shopping for Botox, fillers or laser now ask ChatGPT \"what's the best med spa near me?\" and read the answer before they read reviews.",
    "Which treatment would you most like to book more of?"),
  plumbers: n("plumber", "customers", "an emergency plumber",
    "When a pipe bursts, people grab their phone and ask \"who's a good plumber near me that can come today?\", and more of them now ask an AI, which names just one or two companies.",
    "How do most of your jobs come in today: calls, Google, referrals, Angi?"),
  hvac: n("HVAC company", "customers", "furnace or AC repair",
    "When the furnace dies in January, people ask \"who can fix my furnace today?\", and more of them now ask ChatGPT or Google's AI, which names just a couple of companies.",
    "Is it more install jobs or service calls you'd like more of?"),
  roofers: n("roofer", "homeowners", "a roofer for a roof replacement",
    "After a storm, homeowners ask \"who's a reliable roofer near me?\", and more of them now ask an AI, which names only a few companies.",
    "Do you mostly do replacements, repairs, or insurance work?"),
  electricians: n("electrician", "customers", "a licensed electrician",
    "When the power acts up or they need a panel upgrade, people now ask an AI \"who's a good licensed electrician near me?\", and it names just a few.",
    "Is it more residential or commercial work you'd like more of?"),
  landscaping: n("landscaper", "homeowners", "a landscaping or lawn company",
    "When spring hits, homeowners ask \"who's a good landscaper near me?\", and more of them now ask ChatGPT, which names just a few companies.",
    "Is spring already booked up, or is there room for more jobs?"),
  contractors: n("contractor", "homeowners", "a contractor for a remodel",
    "Before a big remodel, homeowners now ask an AI \"who's a trustworthy contractor near me?\", and it names just a few companies.",
    "What's your favourite kind of project, the kind you'd want ten more of?"),
  painters: n("painter", "homeowners", "a house painter",
    "People looking for a painter now ask ChatGPT \"who's a good house painter near me?\", and it names just a few companies.",
    "Is it mostly interior or exterior work you'd like more of?"),
  "pest control": n("pest control company", "customers", "pest control",
    "When someone finds mice or bed bugs, they want help today, and more of them ask an AI \"who's the best pest control near me?\", which names just one or two.",
    "Do you do more one-time jobs or ongoing plans? Which would you like more of?"),
  cleaning: n("cleaning company", "clients", "a house cleaning service",
    "People looking for a cleaner now ask ChatGPT \"who's a reliable house cleaning service near me?\", and it names just a few companies.",
    "Are you looking for more recurring clients or more one-time deep cleans?"),
  "auto repair": n("auto repair shop", "customers", "an honest mechanic",
    "When the check-engine light comes on, people now ask an AI \"where's an honest mechanic near me?\", and it names just a few shops.",
    "Do you have open bays most weeks, or are you booked solid?"),
  towing: n("towing company", "drivers", "a tow truck",
    "When someone's stranded on the side of the road, they ask their phone for a tow, and more of them now ask an AI, which names just one or two companies.",
    "Do most of your calls come from drivers directly, or from motor clubs and police rotations?"),
  "personal injury lawyers": n("personal injury lawyer", "clients", "a car accident lawyer",
    "After a crash, people now ask ChatGPT \"who's the best car accident lawyer near me?\", and the answer names just a few firms.",
    "What kind of cases would you like more of?"),
  veterinarians: n("vet", "pet owners", "a vet taking new patients",
    "New pet owners and people who just moved now ask an AI \"who's a good vet near me?\", and it names just a few clinics.",
    "Are you taking new clients right now?"),
  gyms: n("gym", "members", "a gym or personal trainer",
    "People looking to get in shape now ask ChatGPT \"what's the best gym near me?\", and it names just a few places.",
    "When do most of your new members sign up, and how do they find you?"),
  "hair salons": n("hair salon", "clients", "a good hair salon",
    "People looking for a new stylist now ask an AI \"what's the best hair salon near me?\", and it names just a few salons.",
    "Do your stylists have open chairs during the week?"),
  barbers: n("barbershop", "clients", "a good barber",
    "Guys new to the area now ask their phone \"where's a good barber near me?\", and more of them ask an AI, which names just a few shops.",
    "Are your chairs full most days, or is there room for more walk-ins?"),
  "insurance agents": n("insurance agent", "clients", "an insurance agent",
    "When people shop for home or auto insurance, more of them now ask ChatGPT \"who's a good local insurance agent?\", and it names just a few.",
    "Which lines would you most like to write more of?"),
  "real estate agents": n("real estate agent", "clients", "a real estate agent",
    "Before they sell or buy, people now ask an AI \"who's the best real estate agent in this area?\", and it names just a few agents.",
    "Are you looking for more listings or more buyers right now?"),
};

// For a lead with no niche, or a niche not listed above.
export const NICHE_DEFAULT = n("business like yours", "customers", "a business like yours",
  "More customers now ask ChatGPT or Google's AI \"who's the best near me?\" before they call anyone, and the answer usually names just a few businesses.",
  "How do most new customers find you today?");

// Prices are never typed into the script: they come from PACKAGES and NEW_YEAR_RATE (src/config.js).
// During the New Year rate the lowest price is that rate (monthlyNow), so the script is built per request.
export const fromPrice = (now = Date.now()) => {
  const monthly = PACKAGES.map((p) => monthlyNow(p, now)).filter(Number.isFinite);
  return monthly.length ? `$${Math.min(...monthly).toLocaleString("en-US")}` : "a monthly fee";
};
export const FROM_PRICE = fromPrice();

// How a voicemail ends. With a business line: that number. Without one: no number at all.
export const callbackLine = (phone = BRAND.callbackPhone) => (String(phone || "").trim()
  ? `Call us back at ${String(phone).trim()}, or look us up at gleydemarketing.com.`
  : "I'll try you again later this week, or you can look us up at gleydemarketing.com.");

export const CALL_SCRIPT = {
  steps: CALL_STEPS,
  objections: OBJECTIONS,
  niches: NICHE_TALK,
  fallback: NICHE_DEFAULT,
  fromPrice: FROM_PRICE,
  callback: callbackLine(),
};
export const callScript = (now = Date.now()) => ({ ...CALL_SCRIPT, fromPrice: fromPrice(now) });
