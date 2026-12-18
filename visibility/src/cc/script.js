// The call script shown beside the caller screen (Call tab). docs/call-script.md explains why each
// part is there. Built for brand-new callers selling one thing: a free 15-minute walkthrough of
// the free AI visibility check, with Sam and Tristan, booked on the Call tab calendar.
//
// Placeholders, filled in on screen from the lead and the caller's niche:
//   {business} {owner} {city} {caller}
//   {pro}       one business in the niche, e.g. "dentist"
//   {customers} who they serve, e.g. "patients"
//   {search}    what a customer asks an AI, e.g. "a dentist taking new patients"
//   {hook}      one niche-specific sentence on why AI answers matter to them
//   {question}  one niche-specific discovery question
//   {fromPrice} the lowest monthly plan price, from PACKAGES in src/config.js
//
// What the research says (Gong's studies of millions of cold calls, and guides on calling small
// offices), and how this script uses it:
//   - Say who you are and why you are calling in the first breath: stating the reason roughly
//     doubles success. "Did I catch you at a bad time?" is the worst opener measured.
//   - Own that it is a cold call and ask for a little time ("permission-based" opener): about 5x
//     the success of "bad time?".
//   - Be specific to them (the free check's findings) and to their trade (the niche hook).
//   - Half of all objections are reflexive brush-offs ("not interested", "send me an email").
//     Agree, ask one easy question, then offer the smallest next step. Our "test drive" is free.
//   - At a front desk, do not pitch: ask for directions to the owner, honestly.
//   - Ask for the meeting with two specific times, then confirm the email before hanging up.
// Never promise rankings or that an AI will recommend them. Always name the company. Honour
// do-not-call requests at once.

import { PACKAGES, monthlyNow } from "../config.js";

export const CALL_STEPS = [
  {
    h: "Before you dial (20 seconds)",
    tip: true,
    t: [
      "Check the pill on the lead card says OK to call.",
      "If the lead shows a free check (the owners run it), pick the ONE finding you will mention.",
      "Open your calendar in your head: have two real open times ready (tap Meeting booked to see them).",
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
      "Sure. We ran a free check on how {business} shows up when people ask ChatGPT or Google's AI for {search} in {city}. There are a couple of things worth fixing, and I'd like to share them with the owner. It takes about a minute. Is now OK, or when's the best time to catch them?",
    ],
  },
  {
    h: "If the owner is out",
    t: [
      "No problem. When's the best time to catch them? ... And what's their first name? ... Is there an email I can send the free report to, so they have it before I call back?",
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
      "So I ran a free check on {business}'s website to see what those AI tools can actually read about you, and found a couple of things. The biggest one: [say ONE \"Say this\" line from the check, word for word].",
      "Did you know about that?",
    ],
  },
  {
    h: "Two quick questions (then listen)",
    t: [
      "{question}",
      "Have you ever asked ChatGPT, or Google, who the best {pro} in {city} is?",
      "Let them talk. Write what they say in the notes. Calls that book meetings are longer, not shorter.",
    ],
  },
  {
    h: "Try it live (only if they are curious)",
    t: [
      "Want to try it with me? Open ChatGPT on your phone and ask: \"Who's a good {pro} in {city}?\" ... What did it say?",
      "If they are named: \"Nice, the walkthrough is about keeping it that way and making sure the details are right.\" If not: \"That's exactly what the walkthrough covers.\" AI answers change from day to day, so one answer is a snapshot, not a verdict.",
    ],
  },
  {
    h: "Book the walkthrough (ask with two times)",
    t: [
      "Here's the easy next step. Sam and Tristan, who own the company, do a free 15-minute video walkthrough of your report. They'll show you what we found and what's worth fixing, even if you end up fixing it yourself. No pressure, and nobody will promise you rankings.",
      "I've got [first open time] or [second open time]. Which works better?",
      "Perfect. What's the best email for the video link and your report? ... (Read it back, letter by letter.)",
      "Can you put it in your calendar now while I'm on the line? If anything comes up, just reply to the email and they'll move it.",
    ],
  },
  {
    h: "If it's a no",
    t: [
      "Two no's means no. \"No problem at all. Can I email you the free report so you have it?\" Get the email, thank them, and end the call. A friendly no today can be a yes in three months.",
    ],
  },
  {
    h: "Voicemail (under 20 seconds, only after a few tries)",
    t: [
      "Hi {owner}, this is {caller} with Gleyde Marketing. I ran a free check on how {business} shows up when people ask AI assistants for {search} in {city}, and found a couple of things worth fixing. Call me back, or reply to my email and I'll send the report. Thanks!",
    ],
  },
  {
    h: "Never say",
    tip: true,
    t: [
      "Never promise rankings, page one, or that ChatGPT or Google will recommend them. Never say we work with or for Google or OpenAI. Never pretend to be a customer, to know the owner, or to be calling about their account. Never say anything the check did not find.",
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
      "Second no: offer to email the report and end politely.",
    ],
  },
  {
    q: "\"Just send me an email.\"",
    a: [
      "Happy to. What's the best email? ... (Read it back.)",
      "The report has a lot in it, so most owners like Sam or Tristan to walk them through it. How about I hold [time] for 15 minutes, and if the report doesn't look useful, just reply and cancel?",
      "Only say an email is coming if you have their address.",
    ],
  },
  {
    q: "\"We already have a marketing guy / an agency / SEO.\"",
    a: [
      "That's great, then you already know this stuff matters. Out of curiosity, has your marketing person talked with you about what ChatGPT and Google's AI answers say about {business}?",
      "(Usually no. It's new.) \"Most haven't yet. The walkthrough is a free second opinion, and you can hand the report straight to them. Want them on the call too?\"",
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
      "The check and the walkthrough are free. If you want us to do the work, plans start at {fromPrice} a month plus a setup fee, and they're listed on our website. Honestly, whether you need anything at all is what the 15 minutes is for. [time] or [time]?",
      "Never discount or make up a deal. Sam and Tristan handle pricing.",
    ],
  },
  {
    q: "\"Who is this?\" / \"How did you get my number?\"",
    a: [
      "I'm {caller} with Gleyde Marketing. We help local businesses show up when people ask AI assistants who to call. Your number came from public business listings, and the free check only looked at your public website. If you'd rather not hear from us, I'll take you off our list right now.",
    ],
  },
  {
    q: "\"We get all our work from referrals.\"",
    a: [
      "That's the best kind of business. These days, even a referral usually looks you up before they call, and more of them ask an AI. If the answer is wrong or names someone else, that referral can go cold. The walkthrough just shows you what they'd see. [time] or [time]?",
    ],
  },
  {
    q: "\"My customers don't use ChatGPT.\" / \"AI is a fad.\"",
    a: [
      "Could be, for your {customers}. The good news is the fixes are the same things that help regular Google search and your Google listing, so nothing is wasted either way. Want to see what the check found?",
    ],
  },
  {
    q: "\"We already show up / we're number one on Google.\"",
    a: [
      "Love that. Then the walkthrough is about keeping it, and making sure the details AI gives out, like your hours and phone number, are right. Have you checked what it says about you lately?",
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
      "I'm sorry, that's frustrating, and you're right to be careful. That's why the first step is free: the report shows exactly what we found, and Sam and Tristan will tell you if it's something you can fix yourself. Nothing to sign on the call, and our plans have no minimum term.",
      "Let Sam and Tristan explain the details; don't guess.",
    ],
  },
  {
    q: "\"Can you guarantee I'll show up in ChatGPT?\"",
    a: [
      "No, and I'd be careful with anyone who says they can. The AI companies decide what to show, and answers change. What we promise is the work: the fixes in your report, done and reported every month.",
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

// Prices are never typed into the script: they come from PACKAGES (src/config.js).
// During the New Year rate the lowest price is that rate (monthlyNow), so the script is built per request.
export const fromPrice = (now = Date.now()) => {
  const monthly = PACKAGES.map((p) => monthlyNow(p, now)).filter(Number.isFinite);
  return monthly.length ? `$${Math.min(...monthly).toLocaleString("en-US")}` : "a monthly fee";
};
export const FROM_PRICE = fromPrice();

export const CALL_SCRIPT = {
  steps: CALL_STEPS,
  objections: OBJECTIONS,
  niches: NICHE_TALK,
  fallback: NICHE_DEFAULT,
  fromPrice: FROM_PRICE,
};
export const callScript = (now = Date.now()) => ({ ...CALL_SCRIPT, fromPrice: fromPrice(now) });
