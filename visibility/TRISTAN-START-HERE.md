# Tristan: start here

Hi Tristan, this is everything you need to work on **Gleyde Marketing** in your own Claude Code. It takes about 15 minutes. You don't need to be a programmer: Claude Code does the typing, and you tell it what you want.

The site is live at **gleydemarketing.com**. Whatever is merged into the `main` branch goes live a few minutes later, so nothing goes to `main` without a passing test run and a yes from an owner.

---

## 1. Get access (one time)

1. **GitHub.** Sam adds you as a collaborator on the repository **`27eydes-blip/Cheats`**: on GitHub, Settings → Collaborators → Add people → your GitHub username. Accept the email invite.
2. **Claude Code.** Use whichever you prefer:
   - **In the browser or Claude app (easiest):** go to **claude.ai/code**, connect your GitHub account when it asks, and pick the `27eydes-blip/Cheats` repository. Nothing to install.
   - **On your computer:** install Node.js 22 or newer from nodejs.org, then follow the install steps at **code.claude.com**, open a terminal and run:
     ```bash
     git clone https://github.com/27eydes-blip/Cheats.git
     cd Cheats
     claude
     ```

## 2. Your first message to Claude Code

Copy and paste this as your first message:

> I'm working on Gleyde Marketing, which is in the `visibility/` folder. Read `visibility/CLAUDE.md`, `visibility/README.md` and `visibility/TRISTAN-START-HERE.md`. Then create a working branch from `main` called `tristan/<short-topic>`, install the dependencies, run the tests, and start the demo server so I can click around the Command Center. Tell me in plain language what you did and give me the link to open.

Claude Code will set everything up and show you a link to the demo.

## 3. Try the demo

The demo runs with fake test data, so nothing you do there is real and nothing reaches the live site.

- **Command Center:** `/team/` on the demo link.
- **Owner logins:** `sam@gleyde.test` and `tristan@gleyde.test`.
- **Caller logins:** `alex@gleyde.test` and `bo@gleyde.test`.
- **Password for all four:** `test-password-123`.

Things to try: sign in as Alex and work a lead; sign in as yourself and look at Home, Leads, Calendar, Clients, Money and Payouts; run a free check from the homepage on `acmeplumbing.example.com` or `badplumb.example.com` (two fake test websites).

## 4. What's in the project

| What | Where |
|---|---|
| Public website and free AI Visibility Check | `visibility/public/`, `visibility/web/`, `visibility/src/audit/` |
| Shareable report and PDF | `visibility/src/report.js`, `visibility/src/pdf.js` |
| Command Center (callers and owners) and the client portal | `visibility/public/cc/`, `visibility/src/cc/` |
| **Prices, the New Year rate, caller commission, goals, calling hours, niches** | **`visibility/src/config.js`**: the one file to edit for business settings |
| The call script and the answers to objections | `visibility/src/cc/script.js` (the pages in `visibility/docs/` are written from it) |
| Caller onboarding and the work playbook | `visibility/docs/onboarding.md`, `visibility/docs/fulfillment-playbook.md` |
| Setup, deploy and security details | `visibility/README.md` |

## 5. Things you can ask for in plain English

1. **Prices.** "Change the Starter, Growth and Domination prices in `src/config.js` to … and check the website, the report and the PDF still look right."
2. **The call script.** "Change the opener in `src/cc/script.js` to … and rewrite the script pages."
3. **Niches.** "Put the Towing niche on hold" or "mark Pest control as recommended" (`LEAD_AUTOFILL.niches`).
4. **Calling hours and compliance.** The calling-hours rules in `src/config.js` are a draft. After a lawyer reviews them, have Claude update them.

## 6. Ground rules (so we don't step on each other)

- **Work on your own branch** (`tristan/...`), never directly on `main`. When something is ready, ask Claude Code to "open a draft pull request into `main`". Merging it is what puts it live.
- **Tests must pass** before anything is merged. Ask Claude Code to "run `npm test` and `npm run e2e` in `visibility/`".
- **Never paste passwords or API keys into the chat or into files.** Real keys (Resend for email, Google, Stripe) go into Cloudflare with `npx wrangler secret put NAME`, or into the local `.dev.vars` file, which is never uploaded.
- **The repository can be read by anyone on the internet.** Never commit a personal email address, a phone number, a home address, a client's details or anything about pay that callers should not see.
- **Protect your own /team account with 2-step sign-in.** On the live site, press **Password** at the top, then **Turn on 2-step sign-in**. It takes about two minutes and an authenticator app on your phone. Save the ten recovery codes somewhere that is not your email. If the phone and the codes are ever both lost, the way back in is in `visibility/README.md` under Security.
- **Honesty is part of the product.** Nothing on the site, in reports or in scripts may promise rankings or that ChatGPT or Google will recommend a client, and the free check never makes up a result. `visibility/CLAUDE.md` tells Claude Code this too.

## 7. Still open

- **Legal review of the calling.** Counsel should confirm calling hours, any state registrations and how numbers are screened against the National Do Not Call Registry. Until then callers are only given businesses in Michigan and nearby states, and the niches where the listed phone is often a personal cell are on hold (`LEAD_AUTOFILL` in `src/config.js`).
- **Making the repository private.** Once it is private, replace the team chat invite and the meeting link, which are in the code today.

Questions: ask Sam, or ask Claude Code. It can explain any part of the code in plain language.
