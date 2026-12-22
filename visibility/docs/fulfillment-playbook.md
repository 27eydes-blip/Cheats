# Fulfillment playbook

What the team actually does after a client signs. Every task maps to a check in the website check (check ids in brackets), so the next check shows progress. Work in this order: **things that block crawling and trust first, content second, off-site work third.**

The work is tracked on the client's page in the Command Center (`/team` > Clients): the website check, the AI questions and answers, the listings, speed, tasks, review requests, the client's own numbers and the reports all live there. Nothing runs on a timer: every check and every report is run by a person.

**Honesty rules for fulfillment:** we report what we did and what we measured. We never report a ranking or AI mention we did not see ourselves, and we never claim credit for changes we can't connect to our work. AI answers vary between people and over time, so every saved answer carries its date, question and app, and one answer is never called a result.

---

## Week 1: baseline

1. Add the client under Clients and press **Run website check now**. This first check is the "before" that every later report compares against.
2. Run the speed and mobile check, and the listings check (Google is read by the website check; Bing, Apple, Facebook and Yelp are checked by hand from the search links).
3. **AI answers, before any work starts.** Write the questions a customer would ask (the page suggests ten; the plan decides how many are reported each month). Ask each one by hand in the client's AI apps (ChatGPT, Google AI Mode and Gemini unless changed in Settings) and paste each answer into the client's page. Ask in a new chat each time, signed out where the app allows it, and ask each question at least twice on different days, because one answer proves nothing. Note which websites the answer names as its sources: those are the places to fix or get listed on. This is the baseline, and it cannot be made later, so do it in week 1.
4. Get access: website (CMS or hosting), Google Business Profile (manager access, not ownership), Google Search Console, Bing Webmaster Tools. Every login stays the client's: we are added as a user, and we never keep a client's password in a chat or an email.
5. Agree a single correct **name, address, phone and hours** with the owner in writing. This is the "source of truth" for everything below (Settings > Their correct details).
6. Write down the client's own starting numbers (Report > Their own numbers): calls, website clicks and direction requests from the Google listing, the review count, and what the client counts as new enquiries.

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

Each month an owner makes the client's report by hand on the client's page (Report), reads it, and only then sends it. The report tool works by month. A Domination client is promised a report every week, so in the weeks between they get a short update written by hand with the same headings (work done, what changed, what is next). Before making the monthly report:

1. Run the website check and the speed check again.
2. Ask the AI questions again, the same questions in the same apps, and paste the answers.
3. Type in the client's own numbers for the month (Report > Their own numbers), from their Google Business Profile and from the client. An empty box is left out of the report; never guess a number.
4. Tick off the tasks that are done and add what is next.

The report then shows, in this order:

1. **Your numbers:** the client's own counts this month against last month.
2. **AI answers:** how many of the answers named the business, app by app and question by question. The report says plainly that answers vary.
3. **Website:** the check score now and before we started, and speed on phones and computers.
4. **Progress since we started.**
5. **Our work:** what was done this month and what is up next.
6. **Listings and reviews.**

No vanity numbers and no claims we can't show. If something got worse, say so and say what we'll do about it.

## Package scope

What each plan includes is defined in one place, `PACKAGES` in `src/config.js`, and the website, the reports and the client agreement's Schedule A all say the same. Read the list there before starting a client's work, and do exactly what their plan lists: this page describes how each kind of work is done, not who gets it.
