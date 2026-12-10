# Tristan: start here

Hi Tristan, this is everything you need to start working on **Gleyde AI Visibility** in your own Claude Code. It takes about 15 minutes. You don't need to be a programmer: Claude Code does the typing, and you tell it what you want.

---

## 1. Get access (one time)

1. **GitHub.** Sam adds you as a collaborator on the private repository **`27eydes-blip/Cheats`**: on GitHub, Settings → Collaborators → Add people → your GitHub username. Accept the email invite.
2. **Claude Code.** Use whichever you prefer:
   - **In the browser or Claude app (easiest):** go to **claude.ai/code**, connect your GitHub account when it asks, and pick the `27eydes-blip/Cheats` repository. Nothing to install.
   - **On your computer:** install Node.js 22 or newer from nodejs.org, then follow the install steps at **code.claude.com**, open a terminal and run:
     ```bash
     git clone https://github.com/27eydes-blip/Cheats.git
     cd Cheats
     git checkout claude/gleyde-visibility-phase-1-5zjen0
     claude
     ```

## 2. Your first message to Claude Code

Copy and paste this as your first message:

> I'm Tristan Kerr, COO and CFO of Gleyde Technologies. I'm working on Gleyde AI Visibility, which is in the `visibility/` folder on the branch `claude/gleyde-visibility-phase-1-5zjen0`. Read `visibility/CLAUDE.md`, `visibility/README.md` and this file (`visibility/TRISTAN-START-HERE.md`). Then create my own working branch from that branch, called `tristan/<short-topic>`, install the dependencies, run the tests, and start the demo server so I can click around the Command Center. Tell me in plain language what you did and give me the link to open.

Claude Code will set everything up and show you a link to the demo.

## 3. Try the demo

The demo runs with fake test data, so nothing you do there is real.

- **Command Center:** `/cc/` on the demo link.
- **Admin logins:** `sam@gleyde.test` and `tristan@gleyde.test`.
- **Caller logins:** `alex@gleyde.test` and `bo@gleyde.test`.
- **Password for all four:** `test-password-123`.

Things to try: sign in as Alex and work a lead; sign in as yourself and look at Pipeline, Calendar, Leaderboard and Payouts; run a free check from the homepage on `acmeplumbing.example.com` or `badplumb.example.com` (two fake test websites).

## 4. What's in the project

| What | Where |
|---|---|
| Public website and free AI Visibility Check | `visibility/public/`, `visibility/src/audit/` |
| Shareable report and PDF | `visibility/src/report.js`, `visibility/src/pdf.js` |
| Command Center (team CRM) | `visibility/public/cc/`, `visibility/src/cc/` |
| **Prices, payout split, goals, calling hours** | **`visibility/src/config.js`**: the one file to edit for business numbers |
| Caller training: script, objections, onboarding, fulfillment | `visibility/docs/` |
| Setup, deploy and security details | `visibility/README.md` |

## 5. Good first jobs for you

You can ask Claude Code for any of these in plain English:

1. **Set the real prices.** "Change the Starter, Growth and Domination prices in `src/config.js` to … and check the report and PDF still look right."
2. **Payout split.** The 30% auditor / 20% caller / 25% Sam / 25% Tristan split is a **draft**. Once the written partner agreement is signed, ask Claude to update `PAYOUT_SPLIT` and remove the draft labels.
3. **Review the training docs** in `visibility/docs/` and ask for edits in your own words.
4. **Calling hours and compliance.** The calling-hours rules in `src/config.js` are a draft. After a lawyer reviews them, have Claude update them.

## 6. Ground rules (so we don't step on each other)

- **Work on your own branch** (`tristan/...`), never directly on `main` or on Sam's branch. When something is ready, ask Claude Code to "open a pull request into `claude/gleyde-visibility-phase-1-5zjen0`" so Sam can review it.
- **Tests must pass** before anything is merged. Ask Claude Code to "run `npm test` and `npm run e2e` in `visibility/`".
- **Never paste passwords or API keys into the chat or into files.** Real keys (Resend for email, Google) go into Cloudflare with `npx wrangler secret put NAME`, or into the local `.dev.vars` file, which is never uploaded.
- **Honesty is part of the product.** Nothing on the site, in reports or in scripts may promise rankings or that ChatGPT or Google will recommend a client, and the audit never makes up a result. `visibility/CLAUDE.md` tells Claude Code this too.
- **Nothing is live yet.** Going live (Cloudflare account, database, domain, email key) is a shared decision; the steps are in the README under "Deploy to Cloudflare".

## 7. Still open

- **No live audits yet.** The checks have not yet been run against real websites. After deploying, audit 5 to 10 real local businesses and check the results by hand.
- **Legal sign-off before anyone dials.** We need counsel to confirm calling hours, any state registrations and how we screen against the National Do Not Call Registry.
- **Business decisions.** Final prices, the signed partner agreement and caller logins.

Questions: ask Sam, or ask Claude Code. It can explain any part of the code in plain language.
