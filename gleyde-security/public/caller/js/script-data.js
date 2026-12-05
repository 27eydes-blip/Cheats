/* The call script. Plain, honest and low-pressure:
     - say who we are and why we're calling, straight away
     - ask permission before every step, and accept "no" the first time
     - never claim or imply they've been hacked; never use invented numbers
   tests/caller-content.test.js checks this file for banned pressure and scare phrases.
   [name] is replaced with the caller's first name on screen. */

export const STAGES = [
  {
    id: "opening",
    label: "Opening",
    say: "Hi, this is [name] with Gleyde Technologies, a small cybersecurity company. Am I speaking with the owner, or the person who looks after your website?",
    then: "If now is a bad time, offer to call back and log a follow-up. Don't push.",
  },
  {
    id: "hook",
    label: "Hook",
    say: "I'll be quick. We help local businesses check that their website and email are set up so it's hard for anyone to pretend to be them, for example with a fake invoice to a client.",
    then: "Pause. Let them respond. If they're not interested, thank them and stop.",
  },
  {
    id: "permission",
    label: "Permission",
    say: "We do a free one-minute check that only looks at public settings, the same things any email provider can see. Would it be okay if I ran it on your website while we're on the phone?",
    then: "Only a clear yes counts. Then open Check, tick \"The owner said yes\", and run it. If it's a no, that's fine: offer to email information instead.",
  },
  {
    id: "results",
    label: "Results",
    say: "Thanks for waiting. Your site came back with a grade of [grade]. The main thing it flagged is [first finding]. In plain terms, [what it can lead to]. That doesn't mean anything has gone wrong. It's a gap worth closing.",
    then: "Read the talking points from the Check screen exactly. Don't add to them or make them sound worse.",
  },
  {
    id: "ask",
    label: "The ask",
    say: "Most of these are fairly quick fixes. Would it be useful to book a short security audit where our team walks you through them? If not, I'm happy to just email you the summary.",
    then: "Yes: book it and log \"Audit booked\". Not now: offer the email, set a follow-up. No: thank them warmly and end the call.",
  },
  {
    id: "close",
    label: "Close",
    say: "Thank you for your time today. I'll send that over now. Have a great rest of your day.",
    then: "End the call and log it straight away while it's fresh.",
  },
];

export const OBJECTIONS = [
  {
    id: "busy",
    label: "\"I'm busy.\"",
    say: "Of course, I'll let you go. Is there a better time for a two-minute call? Or I can just send a short email.",
    then: "Set a follow-up date and time in the lead log.",
  },
  {
    id: "have-it",
    label: "\"We already have IT.\"",
    say: "That's great, it means someone's looking after you. The check is just a quick second opinion that your IT person can use. Would you like me to send the results to them?",
    then: "If they'd still rather not, thank them and wrap up.",
  },
  {
    id: "not-interested",
    label: "\"Not interested.\"",
    say: "Understood, thank you for telling me. Would you like me to make sure we don't call you again?",
    then: "If they say yes, log the outcome as Do not call. Either way, thank them and end the call.",
  },
  {
    id: "how-much",
    label: "\"How much does it cost?\"",
    say: "The check is free and there's no obligation. If you wanted help fixing anything, our team would give you a clear quote after looking at what's actually needed. I don't want to guess a number on the phone.",
    then: "Starting prices are on gleyde.com/services if they want to look.",
  },
  {
    id: "who",
    label: "\"Who are you?\"",
    say: "Fair question. I'm [name] with Gleyde Technologies, LLC, a cybersecurity and software company. You can look us up at gleyde.com, and I'm happy to email you first so you can check us out.",
    then: "Never pressure someone who wants to verify you first. Offer the email.",
  },
  {
    id: "email",
    label: "\"Just send me an email.\"",
    say: "Happy to. What's the best address? I'll send a short note about the free check, and you can reply if it's useful.",
    then: "Log the call, then use the email draft from the lead (Email button). Never paste anything you weren't told.",
  },
];

/* Industry versions of the hook, three pre-call talking points, and the objections that
   industry raises most. Same rules as above: honest, specific, no scare words or numbers.
   Keys match the industry ids in lib/caller/validate.js. */
export const INDUSTRY_SCRIPTS = {
  realestate: {
    label: "Real estate",
    hook: "I'll be quick. Real estate offices send a lot of closing and deposit emails, so we help make sure nobody can easily send email that looks like it came from you.",
    points: [
      "Deposit and closing emails are a common target for look-alike messages, so email sender settings matter here.",
      "Agents often use personal phones and shared logins; ask who manages the website and email.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "re-title", label: "\"The title company handles wire security.\"", say: "That's good to hear. This is about your own email domain, the part clients see from you. The check just shows whether your domain's sender settings are in place.", then: "If they still pass, offer to email a short summary instead." },
    ],
  },
  lending: {
    label: "Lending / mortgage / finance",
    hook: "I'll be quick. Lenders handle a lot of sensitive documents by email and web forms, and we help check that the public side of that is set up well.",
    points: [
      "Lenders usually have written security duties for customer information; don't quote rules, just offer the check.",
      "Ask how applications come in: a website form, email, or a portal.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "fin-compliance", label: "\"Our compliance person covers this.\"", say: "Great, then they'll know exactly what to do with it. The check is a quick outside view they can use. Would it help if I sent the results to them?", then: "Get the compliance contact's name if offered; never push past a no." },
    ],
  },
  legal: {
    label: "Legal",
    hook: "I'll be quick. Law offices trade confidential documents by email every day, and we help check that the public side of your email and website is set up well.",
    points: [
      "Client confidentiality is the theme; keep it calm and factual.",
      "Ask who manages the firm's website and email: often an outside IT company.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "legal-partner", label: "\"I'd need to ask a partner.\"", say: "Of course. I can send a short email you can forward, explaining the free check, so they can decide.", then: "Log a follow-up for a few days later and use the email draft." },
    ],
  },
  homeservices: {
    label: "Home & local services",
    hook: "I'll be quick. Local customers find you through your website and email you for quotes, and we help check that those are set up so nobody can easily pretend to be you.",
    points: [
      "Their website is how new customers find them: keep it about trust and quotes.",
      "Many sites were built once and not touched since; ask who updates it.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "hs-website-guy", label: "\"My website guy does all that.\"", say: "Perfect, then this is easy to pass along. The check gives them a short list they can look at. Want me to send it to you or to them?", then: "Offer to email the summary; don't ask for their developer's login or details." },
    ],
  },
  healthcare: {
    label: "Healthcare",
    hook: "I'll be quick. Practices handle appointment requests and patient messages online, and we help check that the public side of your website and email is set up well.",
    points: [
      "Patient privacy is the theme; never ask about patient data or systems.",
      "Ask who manages the practice website and email, often an outside vendor.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "hc-vendor", label: "\"Our software vendor handles security.\"", say: "That makes sense for the practice software. This check only looks at your public website and email settings, which vendors often don't cover. Would a quick look be useful?", then: "Accept a no straight away; offer to email information." },
    ],
  },
  retail: {
    label: "Retail / e-commerce",
    hook: "I'll be quick. Shoppers trust your website with orders and their details, and we help check that the public side of it is set up well.",
    points: [
      "Their store and checkout pages are the focus; card processing is usually handled by a provider.",
      "Ask which platform the store runs on and who updates it.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [
      { id: "rt-platform", label: "\"Our platform takes care of security.\"", say: "The platform covers a lot, you're right. The check looks at the settings that are still yours, like your domain's email setup. Want me to run it?", then: "Only run it after a clear yes." },
    ],
  },
  other: {
    label: "Other",
    hook: STAGES[1].say,
    points: [
      "Lead with who you are and why you're calling, then ask permission.",
      "Ask who manages their website and email.",
      "Offer the free one-minute check of public settings, only with their clear yes.",
    ],
    objections: [],
  },
};

/* The reminder shown on every call screen. */
export const COMPLIANCE_REMINDER = "No scare tactics, no false claims. Never suggest anything bad has already happened to them, never invent numbers, and accept \"no\" the first time.";
