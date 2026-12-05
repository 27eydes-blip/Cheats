/* Follow-up email drafts. Plain text, previewed and copied by the caller, never sent by us.
   Findings come only from a real stored check result; with no check there are no findings.
   Every value is plain text, so there is nothing to escape here (the page shows it with
   textContent). */

const firstWord = (s) => String(s || "").trim().split(/\s+/)[0] || "";

export function afterCheckEmail({ contactName, business, domain, grade, findings, callerName }) {
  const hi = contactName ? `Hi ${firstWord(contactName)},` : "Hi there,";
  const list = (findings || []).slice(0, 3);
  const lines = [
    hi,
    "",
    `Thanks for taking a few minutes on the phone today, and for saying yes to the free website security check for ${domain}.`,
    "",
    `The check gave ${business || domain} a grade of ${grade}. It only looks at public settings, the same way a browser or email provider does, so it isn't a full audit and it doesn't mean anything has gone wrong.`,
  ];
  if (list.length) {
    lines.push("", list.length === 1 ? "The one thing worth looking at first:" : `The ${list.length === 2 ? "two" : "three"} things worth looking at first:`);
    list.forEach((f, i) => lines.push(`${i + 1}. ${f.title}: ${f.say} ${f.leadsTo}`));
  } else {
    lines.push("", "It didn't flag anything that needs attention first, which is good news.");
  }
  lines.push(
    "",
    list.length
      ? "These are usually straightforward for whoever manages your website or email. If you'd like, we can walk through them with you in a short security audit. There's no obligation either way."
      : "If you'd ever like a deeper look than a public check can give, we offer a short security audit. There's no obligation either way.",
    "",
    "If you'd rather not hear from us again, just reply and say so.",
    "",
    "Best,",
    callerName || "",
    "Gleyde Technologies, LLC",
  );
  return { subject: `Your free website security check for ${domain}`, body: lines.join("\n").trim() };
}

export function noAnswerEmail({ contactName, business, callerName }) {
  const hi = contactName ? `Hi ${firstWord(contactName)},` : "Hi there,";
  const body = [
    hi,
    "",
    `I tried calling ${business || "your office"} today and couldn't reach you, so I thought I'd send a quick note instead.`,
    "",
    "I'm with Gleyde Technologies. We offer small businesses a free, read-only check of their website and email security settings. It takes about a minute, only looks at public information, and you get a plain-English summary.",
    "",
    "If that sounds useful, just reply with a good time to talk. If not, no problem, and reply \"no thanks\" so we don't contact you again.",
    "",
    "Best,",
    callerName || "",
    "Gleyde Technologies, LLC",
  ].join("\n").trim();
  return { subject: `Quick note from Gleyde Technologies${business ? ` for ${business}` : ""}`, body };
}

/* The caller's own booking link, so the owner picks a time that suits them. */
export function bookingEmail({ contactName, business, callerName, bookingUrl, bookedFor }) {
  const hi = contactName ? `Hi ${firstWord(contactName)},` : "Hi there,";
  const when = bookedFor ? new Date(`${bookedFor}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }) : null;
  const body = [
    hi,
    "",
    when
      ? `Thanks for booking a security audit with Gleyde Technologies for ${when}. If you need to pick a different time, you can use this link:`
      : `Thanks for your time on the phone today. If you'd like to go ahead with a short security audit${business ? ` for ${business}` : ""}, you can pick a time that suits you here:`,
    "",
    bookingUrl,
    "",
    "The audit is a conversation with our team about your website and email settings. There's no obligation, and you can cancel any time.",
    "",
    "Best,",
    callerName || "",
    "Gleyde Technologies, LLC",
  ].join("\n").trim();
  return { subject: when ? "Your Gleyde security audit" : "Booking your Gleyde security audit", body };
}

/* A gentle follow-up after an earlier conversation. */
export function followUpEmail({ contactName, business, callerName }) {
  const hi = contactName ? `Hi ${firstWord(contactName)},` : "Hi there,";
  const body = [
    hi,
    "",
    `Following up on our earlier conversation${business ? ` about ${business}` : ""}.`,
    "",
    "Is now a better time to look at the free website security check, or a short audit with our team? It only looks at public settings, and there's no obligation.",
    "",
    "If you'd rather not hear from us again, just reply and say so.",
    "",
    "Best,",
    callerName || "",
    "Gleyde Technologies, LLC",
  ].join("\n").trim();
  return { subject: `Following up from Gleyde Technologies${business ? ` for ${business}` : ""}`, body };
}
