// Writes docs/call-script.md and docs/objections.md from src/cc/script.js: node scripts/call-script-docs.mjs
import { CALL_SCRIPT as S } from '../src/cc/script.js';
import { writeFileSync } from 'node:fs';
const q = (t) => t.split('\n').map((l) => '> ' + l).join('\n');
let a = `# Call script

The Call tab in the Command Center shows this script beside each lead, filled in with the business, the owner, the city and lines for the caller's niche. The words live in \`src/cc/script.js\`; change them there, then run \`node scripts/call-script-docs.mjs\` to rewrite this page. Read it out loud a few times until it sounds like you.

## Why it is built this way

- **Say who you are and why you are calling, right away.** In Gong's study of hundreds of millions of cold calls, stating the reason for the call roughly doubled the success rate. "Did I catch you at a bad time?" was the worst opener measured (about 2% success).
- **Own the cold call and ask for 30 seconds.** The "permission-based" opener ("this is a cold call, can I take 30 seconds to tell you why I called?") scored about 11%, five times "bad time?".
- **Be specific.** Every call uses a line written for their trade, and invites the owner to ask ChatGPT about their own city. Callers don't run the free check (owners only), so never say you checked or found anything on their website.
- **Do not pitch the front desk.** Ask them for directions to the owner, politely and honestly, and get a name and a time.
- **Sell the free test drive, not the plan.** The only goal is a free 15-minute video call with our team. Never say a price (it depends on what they want done, covered on the call) and never name the owners. Ask with two specific times, confirm the email, name and phone number before hanging up.
- **Confirm it out loud before you book.** Get their real first name, read back the day, time, name and email, and book only after a clear yes. A meeting booked without a name or a spoken yes is the one most likely to be a no-show.
- **Let them talk.** Successful cold calls are about twice as long as failed ones.
- **Never leave your own cell number on a voicemail.** A callback to a personal phone is lost the day that caller stops calling. The voicemail gives the business line when there is one, and the website when there is not.

Sources: [Gong: best and worst cold call openers](https://www.gong.io/blog/the-best-and-worst-cold-call-openers-backed-by-data-from-300m-calls), [Gong: cold call stats](https://www.gong.io/blog/cold-call-stats), [Gong: top cold call objections](https://www.gong.io/blog/we-found-the-top-objections-across-300m-cold-calls-heres-how-to-handle-them-all), [Kixie: calling medical and dental practices past the front desk](https://www.kixie.com/sales-blog/cold-calling-medical-dental-practices/).

Placeholders: {business}, {owner}, {city}, {caller}; {pro}, {customers}, {search}, {hook} and {question} come from the niche table at the end; {callback} is how a voicemail ends. Right now it reads: "${S.callback}"

`;
for (const s of S.steps) a += `## ${s.h}\n\n` + s.t.map((t) => (s.tip ? '- ' + t : q(t))).join(s.tip ? '\n' : '\n\n') + '\n\n';
a += `## Lines for each niche\n\n| Niche | {pro} | {customers} | {search} | {hook} | {question} |\n|---|---|---|---|---|---|\n`;
for (const [k, v] of [...Object.entries(S.niches), ['(any other)', S.fallback]]) a += `| ${k} | ${v.pro} | ${v.customers} | ${v.search} | ${v.hook} | ${v.question} |\n`;
writeFileSync(new URL('../docs/call-script.md', import.meta.url), a);
let b = `# Objections, with honest answers

These are the tap-to-open answers under "If they say…" on the Call tab (\`src/cc/script.js\`).

Rules for every objection:

1. **Agree with what's true.** About half of all objections are reflexive brush-offs ("not interested", "send me something"). Agreeing lowers the guard.
2. **Answer in one or two sentences, then ask one question.** Do not lecture.
3. **Offer the smallest next step:** the free 15-minute call, or gleydemarketing.com.
4. **Never invent a fact to win.** If you don't know, say "Our team can answer that on the call."
5. **Two no's means no.** Thank them, mention gleydemarketing.com, end the call. If they ask not to be called, tap **Do not call**.

`;
for (const o of S.objections) b += `### ${o.q}\n\n` + o.a.map(q).join('\n\n') + '\n\n';
writeFileSync(new URL('../docs/objections.md', import.meta.url), b);
