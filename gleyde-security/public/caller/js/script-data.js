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
