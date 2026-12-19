# Fulfillment playbook

What the team actually does after a client signs. Every task maps to a check in the free audit (check ids in brackets), so the next audit shows progress. Work in this order: **things that block crawling and trust first, content second, off-site work third.**

**Honesty rules for fulfillment:** we report what we did and what we measured. We never report a ranking or AI mention we did not see ourselves, and we never claim credit for changes we can't connect to our work. AI answers vary between people and over time; screenshot them with the date, question and tool.

---

## Week 1: baseline

1. Run the free check on the client's site and save the report link in the lead.
2. Ask the same 5 to 10 questions in ChatGPT, Perplexity, Gemini and Google (for example "best {industry} in {city}", "{industry} near {neighbourhood} open Saturday"). Screenshot each answer with the date. This is the baseline.
3. Get access: website (CMS or hosting), Google Business Profile (manager access, not ownership), Google Search Console, Bing Webmaster Tools.
4. Agree a single correct **name, address, phone and hours** with the owner in writing. This is the "source of truth" for everything below.

## 1. Site fixes

- **HTTPS** everywhere, with HTTP redirecting to HTTPS [crawl-https].
- **robots.txt**: allow Googlebot, Bingbot, GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot and Google-Extended unless the owner chooses otherwise. Explain the choice: blocking training crawlers is a reasonable decision; blocking search crawlers hides them from answers [crawl-ai-bots].
- **Firewall / bot protection**: make sure the host or CDN isn't returning 403s or challenges to the crawlers above [crawl-firewall].
- **XML sitemap** listing the real pages, referenced in robots.txt and submitted in Search Console and Bing [crawl-sitemap].
- Remove accidental `noindex`, fix canonical tags [crawl-indexable].
- Mobile viewport and readable text; compress images and remove heavy scripts until load time is reasonable [crawl-mobile, crawl-speed, crawl-pagespeed].

## 2. Schema (structured data)

- **LocalBusiness** (most specific type, e.g. `Plumber`, `Dentist`) in JSON-LD on the home and contact pages, with name, address, phone, hours, `areaServed`, `url`, `sameAs` (profiles) [schema-localbusiness].
- **Organization** with logo and `sameAs` [schema-organization].
- **Service** markup on each service page [schema-service].
- **FAQPage** only on pages that show those questions and answers visibly [schema-faq].
- Reviews markup only for reviews shown on the page and only where Google's rules allow it; never mark up reviews copied from elsewhere [schema-review].
- Validate every change with the Schema.org validator and Google's Rich Results Test [schema-valid]. Schema must match what's visible on the page.

## 3. Content and FAQ pages

- A clear **title** with service and city on each key page [content-title].
- **Answer first:** the first paragraph of each page says what the business does, where, and for whom, in plain words [content-answer-first].
- **One page per main service**, with price ranges if the owner is willing, process, timeframes and real photos [content-service-pages].
- A **service-area** section or pages for the towns they truly serve; no thin doorway pages with swapped town names [content-service-area].
- An **FAQ page** built from real questions customers ask (ask the owner and front-desk staff) [content-questions].
- Specific facts: years in business, licence numbers, warranties, brands serviced [content-specifics, content-depth].
- **About and team** pages with real names and photos; licences and insurance shown [trust-about, trust-team, trust-licenses].

The owner approves all copy before it goes live. We do not publish AI-generated text without a human editing and fact-checking it.

## 4. Google Business Profile clean-up

- Name exactly as it appears on signage (no keyword stuffing; it breaks Google's rules).
- Correct primary category plus relevant secondary categories.
- Address or service area, phone and hours matching the source of truth, including holiday hours.
- Services and products listed, description written plainly, real photos added monthly.
- Description, services and attributes filled in completely: Google removed the Q&A section in late 2025, and its AI "Ask" button answers from the profile and reviews.
- Respond to every review, positive and negative, politely and without personal details [nap-google, trust-reviews].

## 5. Review request system

- Short review link from the Business Profile.
- Text and email templates the owner sends **after** a job is complete, to every customer (not only happy ones).
- No incentives, no gating ("only ask if they were happy"), no fake or employee reviews. These break Google's and the FTC's rules.
- Track count and average rating monthly.

## 6. Citation clean-up

- Find listings on the major directories and data aggregators (Bing Places, Apple Business (formerly Apple Business Connect), Yelp, BBB, Facebook, industry directories, the local chamber).
- Correct name, address, phone, hours and URL to match the source of truth; claim where possible; remove duplicates [nap-phone, nap-name, nap-address, nap-schema-match].
- Link the main profiles from the site and in `sameAs` [trust-profiles].
- Keep a spreadsheet of every listing, login owner (always the client), status and date checked.

## 7. Monthly reporting

Each month the client gets a one-page report:

1. **Work done**, task by task, with links.
2. **Audit score** from the free check this month vs last month and vs baseline.
3. **AI answer check:** the same questions as the baseline, in the same tools, with dated screenshots. Say plainly whether they were named, and that answers vary.
4. **Google Business Profile insights** and **Search Console** clicks and impressions, if access was given.
5. **Reviews:** new count and average rating.
6. **Next month's plan.**

No vanity numbers and no claims we can't show. If something got worse, say so and say what we'll do about it.

## Package scope

What each plan includes is defined in `src/config.js` (`PACKAGES`) and printed in every report. Starter covers sections 1, 2 (core schema), 4 and a monthly report. Growth adds 3, 5 and the monthly AI answer check. Domination adds 6, new content each month, local PR outreach and a quarterly competitor gap review. If the config changes, update this paragraph.
