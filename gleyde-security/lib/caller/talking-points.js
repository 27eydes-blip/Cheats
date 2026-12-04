/* Plain-English talking points for the caller, one per scanner check.

   Rules for every line here (they are read aloud to business owners):
     - Describe what the check found and what that gap makes POSSIBLE. Never say or imply
       that anything bad has already happened: a passive check can't know that.
     - No statistics, percentages or "most businesses" claims.
     - No fear words ("hacked", "under attack", "urgent") and no pressure.
   Talking points are only ever attached to real findings returned by the scanner; an id
   without an entry here gets a neutral generic line, never an invented one. */

export const TALKING_POINTS = {
  spf: {
    say: "Your domain doesn't clearly list which servers are allowed to send email for you.",
    leadsTo: "That makes it easier for someone else to send email that looks like it came from your business, such as a fake invoice or payment request to a client.",
  },
  dmarc: {
    say: "Your domain doesn't tell email providers what to do with messages that fake your address.",
    leadsTo: "Without that instruction, a forged email using your business name can still reach your clients' inboxes, for example a fake invoice or a request to change payment details.",
  },
  dkim: {
    say: "We couldn't find a digital signature setup for your outgoing email.",
    leadsTo: "Signatures help providers tell your real email from imitations. Without them, your genuine email is more likely to land in spam and fakes are harder to spot.",
  },
  mtasts: {
    say: "Your email doesn't require an encrypted connection when other servers deliver mail to you.",
    leadsTo: "This is a lower-priority setting. It helps make sure mail sent to you can't be quietly downgraded to an unencrypted connection on the way.",
  },
  https: {
    say: "Your website doesn't load securely over HTTPS.",
    leadsTo: "Browsers show visitors a 'Not secure' warning, and anything typed into the site, like a contact form, can be read or changed on public Wi-Fi.",
  },
  redirect: {
    say: "People who type your address without 'https' aren't automatically sent to the secure version.",
    leadsTo: "Some visitors end up on the unencrypted version of the site, where what they type isn't protected.",
  },
  hsts: {
    say: "Your site doesn't tell browsers to always use the secure connection.",
    leadsTo: "It's a quick setting. Without it, a visitor on a shared network can be pushed onto an unencrypted connection before the secure one loads.",
  },
  certexpiry: {
    say: "Your website's security certificate is close to expiring, or has expired.",
    leadsTo: "When it lapses, browsers show visitors a full-page warning and most people leave instead of continuing.",
  },
  csp: {
    say: "Your site doesn't set a content security policy, a rule list for which scripts may run.",
    leadsTo: "If someone ever managed to slip code onto a page, this policy is what stops it from running in visitors' browsers.",
  },
  clickjacking: {
    say: "Other websites are allowed to show your site inside a frame.",
    leadsTo: "That can be used to trick visitors into clicking buttons on your site without realizing it. It's usually a five-minute fix.",
  },
  nosniff: {
    say: "A small browser safety setting is missing.",
    leadsTo: "It's a low-priority, five-minute fix that stops browsers from guessing file types in unsafe ways.",
  },
  referrer: {
    say: "Your site doesn't limit what page addresses get passed along when visitors click links to other sites.",
    leadsTo: "Low priority. Page addresses can sometimes include details you'd rather not share with other websites.",
  },
  permissions: {
    say: "Your site doesn't switch off browser features it doesn't use, like the camera or location.",
    leadsTo: "Low priority. It's a quick setting that limits what any script on the page could ask the visitor for.",
  },
  disclosure: {
    say: "Your website shows which software version it runs.",
    leadsTo: "That makes it easier for automated tools to match your site to known problems in that version. Hiding it is quick.",
  },
  software: {
    say: "Part of the software your website runs on looks out of date.",
    leadsTo: "Outdated versions can have publicly known weaknesses that are fixed in newer releases, so updating is usually the single most useful step.",
  },
  cookies: {
    say: "Some of your website's cookies are missing standard safety flags.",
    leadsTo: "Those flags help keep login and session cookies from being read by scripts or sent over unencrypted connections.",
  },
  mixed: {
    say: "Your secure pages load some content over an insecure connection.",
    leadsTo: "Browsers may block that content or show a warning, and the insecure parts can be altered in transit.",
  },
  forms: {
    say: "A form on your site sends information without encryption.",
    leadsTo: "Whatever a visitor types into that form, like their name, phone or details about their situation, can be read on the way.",
  },
  thirdparty: {
    say: "Your site loads several scripts from other companies.",
    leadsTo: "Each one runs with full access to your pages, so it's worth confirming they're all still needed and from trusted sources.",
  },
  exposed: {
    say: "A file that's normally kept private appears to be reachable on your website.",
    leadsTo: "Files like that can contain settings or passwords. We didn't open its contents. The safe next step is for your web host or developer to remove public access today.",
  },
  blocklist: {
    say: "A public safe-browsing list currently flags your website.",
    leadsTo: "Browsers may warn visitors away from your site until it's reviewed and cleared. Your web host or developer should look at it promptly.",
  },
  domainexpiry: {
    say: "Your domain name is coming up for renewal soon.",
    leadsTo: "If it lapses, your website and email stop working, and someone else can register the name. Turning on auto-renew avoids that.",
  },
  registrarlock: {
    say: "Your domain doesn't have a transfer lock turned on.",
    leadsTo: "The lock makes it harder for anyone to move your domain to another registrar without your approval. It's a free setting.",
  },
  dnssec: {
    say: "Your domain doesn't use DNSSEC, which signs your domain's address records.",
    leadsTo: "It helps make sure visitors and email reach your real servers and not an impostor. A medium-priority setting at your DNS provider.",
  },
  caa: {
    say: "Your domain doesn't limit which companies may issue security certificates for it.",
    leadsTo: "Low priority. It's a one-line setting that narrows who can create a certificate for your name.",
  },
  securitytxt: {
    say: "Your site doesn't publish a security contact.",
    leadsTo: "Low priority. It just gives people who spot a problem a clear way to tell you about it.",
  },
};

const GENERIC = {
  say: "The check flagged this setting as one worth reviewing.",
  leadsTo: "The full report explains what it means and how to fix it.",
};

/* Turns the scanner's top priorities into the caller's three findings. Only real findings. */
export function findingsForCaller(priorities) {
  return (Array.isArray(priorities) ? priorities : []).slice(0, 3).map((p) => {
    const tp = Object.hasOwn(TALKING_POINTS, p.id) ? TALKING_POINTS[p.id] : GENERIC;
    return { id: p.id, title: p.title, detail: p.why, impact: p.impact, say: tp.say, leadsTo: tp.leadsTo };
  });
}
