/* Gleyde Shield: ONE switch for "launching soon" vs "live".

   Shield monitoring is not built yet, so the site must never say or imply that it is running.

   To flip it later:
     1. Change SHIELD_STATUS below to "live" (only once monitoring really runs for customers).
     2. Run `npm run shield:sync`. It rewrites every marked region in the pages
        (<!-- shield:NAME --> ... <!-- /shield:NAME -->) from COPY below.
     3. Run `npm test`. tests/shield.test.js fails if any page is out of sync with this flag, or if
        "soon" pages claim monitoring is running. The AI chat prompt reads this flag directly.

   The pages are plain static HTML (strict CSP, no inline scripts), so nothing is switched at
   runtime: what is in the HTML is exactly what visitors and search engines see. */

export const SHIELD_STATUS = "soon"; // "soon" | "live"

export const SHIELD_LIVE = SHIELD_STATUS === "live";

/* Plans: the same in both states. Prices are early-access prices while SHIELD_STATUS is "soon". */
export const PLANS = [
  {
    id: "essentials",
    name: "Essentials",
    price: 200,
    who: "For one small-business website.",
    features: ["Monitoring of your website", "Scheduled website checks (uptime, certificate, HTTPS, security headers, email)", "Uptime and SSL certificate alerts", "Email alerts", "Monthly security report"],
  },
  {
    id: "business",
    name: "Business",
    price: 300,
    who: "For practices that hold client or patient data.",
    features: ["Everything in Essentials", "Daily security scans", "Email security watch (SPF, DKIM, DMARC)", "Outdated software and plugin alerts (planned, not built yet)", "Alerts by email and text message (text alerts still in testing)", "Quarterly review call"],
  },
  {
    id: "pro",
    name: "Pro",
    price: 500,
    who: "For firms that want hands-on help when an alert fires.",
    features: ["Everything in Business", "Owner-verified deeper checks", "Priority response when an alert fires", "Hands-on help with new issues", "Monthly review call"],
  },
];

const ARROW = '<span class="arrow" aria-hidden="true">&rarr;</span>';
const JOIN = (cls) => `<a class="btn ${cls} plan-btn" href="/contact">Join the early-access list ${ARROW}</a>`;
const BOOK = (cls) => `<a class="btn ${cls} plan-btn" href="/contact">Book an audit ${ARROW}</a>`;

/* Every region that differs between the two states. Keys are the marker names in the HTML. */
export const COPY = {
  /* ---------------- shield.html ---------------- */
  "head-title": {
    soon: "<title>Gleyde Shield (Launching Soon) | Gleyde Technologies</title>",
    live: "<title>Gleyde Shield Monitoring | Gleyde Technologies</title>",
  },
  "head-desc": {
    soon: '<meta name="description" content="Gleyde Shield, monthly website security monitoring, is launching soon. Join the early-access list. Early-access pricing from $200 a month.">',
    live: '<meta name="description" content="Gleyde Shield: ongoing website security monitoring, alerts and a monthly report. Plans from $200 a month.">',
  },
  "og-title": {
    soon: '<meta property="og:title" content="Gleyde Shield (Launching Soon) | Gleyde Technologies">',
    live: '<meta property="og:title" content="Gleyde Shield Monitoring | Gleyde Technologies">',
  },
  "og-desc": {
    soon: '<meta property="og:description" content="Gleyde Shield, monthly website security monitoring, is launching soon. Join the early-access list. Early-access pricing from $200 a month.">',
    live: '<meta property="og:description" content="Gleyde Shield: ongoing website security monitoring, alerts and a monthly report. Plans from $200 a month.">',
  },
  hero: {
    soon: `<p class="eyebrow reveal">Gleyde Shield &middot; Launching soon</p>
        <h1 class="reveal d1">Fixed once. <em>Checked every month, soon.</em></h1>
        <p class="lede reveal d2">Shield is the monthly monitoring plan we&rsquo;re building for after your Full Audit &amp; Fix. It isn&rsquo;t running yet. Join the early-access list and we&rsquo;ll tell you the day it launches.</p>
        <p class="reveal d3"><a class="btn btn-gold" href="/contact">Join the early-access list ${ARROW}</a></p>`,
    live: `<p class="eyebrow reveal">Gleyde Shield</p>
        <h1 class="reveal d1">Fixed once. <em>Checked every month.</em></h1>
        <p class="lede reveal d2">Ongoing monitoring, alerts when a check fails or gets worse, and a monthly security report in plain English.</p>`,
  },
  how: {
    soon: `<div class="section-head reveal">
          <p class="eyebrow">What Shield will do</p>
          <h2 id="how-shield-title">Watched, alerted, reported.</h2>
          <p class="lede">Planned for launch. None of this is running for customers yet.</p>
        </div>
        <ul class="values">
          <li class="reveal"><h3>Scheduled checks</h3><p>We&rsquo;ll re-check your website&rsquo;s uptime, certificate, HTTPS redirect, security headers and email security (SPF, DKIM, DMARC) on a schedule.</p></li>
          <li class="reveal d1"><h3>Alerts</h3><p>If your site stops responding, its certificate nears expiry, or one of these checks gets worse, we&rsquo;ll alert you (usually within about 30 minutes for an outage), with what it means and what happens next.</p></li>
          <li class="reveal d2"><h3>Monthly report</h3><p>One clear report each month: your status, what changed, and what we recommend.</p></li>
        </ul>`,
    live: `<div class="section-head reveal">
          <p class="eyebrow">How Shield works</p>
          <h2 id="how-shield-title">Watched, alerted, reported.</h2>
        </div>
        <ul class="values">
          <li class="reveal"><h3>Scheduled checks</h3><p>We check your website&rsquo;s uptime, certificate, HTTPS redirect, security headers and email security (SPF, DKIM, DMARC) on a schedule.</p></li>
          <li class="reveal d1"><h3>Alerts</h3><p>If your site stops responding, its certificate nears expiry, or one of these checks gets worse, we alert you (usually within about 30 minutes for an outage), with what it means and what happens next.</p></li>
          <li class="reveal d2"><h3>Monthly report</h3><p>One clear report each month: your status, what changed, and what we recommend.</p></li>
        </ul>`,
  },
  "path-lede": {
    soon: '<p class="lede">When Shield launches, it will start after your $1,000 Full Audit &amp; Fix, so monitoring begins from a clean, verified website instead of a list of old problems.</p>',
    live: '<p class="lede">Shield begins after your $1,000 Full Audit &amp; Fix, so monitoring starts from a clean, verified website instead of a list of old problems.</p>',
  },
  /* Used on shield.html and services.html. */
  "flow-shield": {
    soon: '<p class="flow-name">Gleyde Shield</p><p class="flow-price">Launching soon</p><p>Monthly monitoring after your audit. Early-access pricing from $200 / month.</p>',
    live: '<p class="flow-name">Gleyde Shield</p><p class="flow-price">from $200 / month</p><p>Shield keeps watching and alerts you when a check fails or gets worse.</p>',
  },
  "plans-head": {
    soon: `<p class="eyebrow">Early-access pricing</p>
          <h2 id="plans-title">Choose your Shield.</h2>
          <p class="lede">Launching soon. These are early-access prices. Joining the list is free, commits you to nothing, and nothing is billed until Shield is live.</p>`,
    live: `<p class="eyebrow">Plans</p>
          <h2 id="plans-title">Choose your Shield.</h2>`,
  },
  "btn-essentials": { soon: JOIN("btn-line"), live: BOOK("btn-line") },
  "btn-business": { soon: JOIN("btn-gold"), live: BOOK("btn-gold") },
  "btn-pro": { soon: JOIN("btn-line"), live: BOOK("btn-line") },
  "plans-note": {
    soon: '<p class="note reveal">Early-access pricing, per website, billed monthly once Shield launches. Shield will start after your Full Audit &amp; Fix.</p>',
    live: '<p class="note reveal">Prices are per website, billed monthly. Shield starts after your Full Audit &amp; Fix.</p>',
  },
  closing: {
    soon: `<h2>Be first in line.</h2>
        <p>Shield is launching soon. The $1,000 <a class="link" href="/services">Full Audit &amp; Fix</a> is available today and finds and fixes every risk.</p>
        <a class="btn btn-line" href="/contact">Join the early-access list ${ARROW}</a>`,
    live: `<h2>Start with your audit.</h2>
        <p>The $1,000 Full Audit &amp; Fix finds and fixes the risks in scope. Shield keeps watching after that.</p>
        <a class="btn btn-line" href="/contact">Book an audit ${ARROW}</a>`,
  },

  /* ---------------- index.html (home panel) ---------------- */
  "home-text": {
    soon: `<p class="eyebrow">Gleyde Shield &middot; Launching soon</p>
          <h2 id="shield-home-title">Fixed once. <em>Checked every month, soon.</em></h2>
          <p class="lede">Shield is the monthly monitoring plan we&rsquo;re building for after your Full Audit &amp; Fix. It isn&rsquo;t running yet, so join the early-access list to hear first.</p>
          <p class="shield-home-links"><a class="link" href="/contact">Join the early-access list ${ARROW}</a> <a class="link" href="/shield">See early-access pricing ${ARROW}</a></p>`,
    live: `<p class="eyebrow">Gleyde Shield</p>
          <h2 id="shield-home-title">Fixed once. <em>Checked every month.</em></h2>
          <p class="lede">Every Full Audit &amp; Fix leads into Shield: ongoing monitoring, alerts and a monthly security report.</p>
          <p class="shield-home-links"><a class="link" href="/shield">Explore Shield plans ${ARROW}</a></p>`,
  },
  "home-mini-label": {
    soon: '<ul class="shield-mini reveal d1" aria-label="Shield early-access pricing">',
    live: '<ul class="shield-mini reveal d1" aria-label="Shield plans">',
  },

  /* ---------------- services.html ---------------- */
  "services-link": {
    soon: `<p class="reveal"><a class="link" href="/shield">See Shield early-access pricing ${ARROW}</a></p>`,
    live: `<p class="reveal"><a class="link" href="/shield">See Gleyde Shield plans ${ARROW}</a></p>`,
  },
};

/* What the AI chat assistant may say about Shield. */
const priceList = PLANS.map((p) => `${p.name} $${p.price}/month`).join(", ");
export const CHAT_SHIELD = {
  soon: `(2) Gleyde Shield, a monthly monitoring plan for after the audit, is LAUNCHING SOON and is not running yet. Never say or imply that Shield, monitoring or alerts are active for anyone. Visitors can join the early-access list on the contact page (/contact). Early-access pricing: ${priceList}, per website; details are on the /shield page.`,
  live: `(2) Gleyde Shield, monthly monitoring that starts after the audit: ongoing monitoring, alerts and a monthly security report. Plans: ${priceList}, per website; details are on the /shield page.`,
};
export const CHAT_PRICES = {
  soon: "Gleyde Shield early-access pricing at $200, $300 or $500 per month (Shield is launching soon, not live yet)",
  live: "Gleyde Shield at $200, $300 or $500 per month",
};
