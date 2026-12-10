// The short call script shown beside the caller screen. The full version, with discovery
// questions and objections, is docs/call-script.md and docs/objections.md.
// {business}, {owner}, {city}, {industry}, {caller} are filled in on screen.

export const CALL_SCRIPT = [
  { h: 'Opener (about 30 seconds)', t: 'Hi, is this {owner}? This is {caller} with Gleyde Technologies. I’ll be quick, and you can tell me to get lost. We help {industry} businesses in {city} show up when customers ask ChatGPT or Google’s AI who to call. I ran a free check on {business}’s website, and found a couple of specific things. Do you have 30 seconds for me to tell you what they are?' },
  { h: 'Say something specific and true', t: 'Use the “Say this” lines from the check on the left, word for word. Only say what the check found. If you have not run the check, run it now or skip this part.' },
  { h: 'Discovery', t: 'How do most new customers find you today? Have you ever asked ChatGPT who the best {industry} in {city} is? Who looks after your website and your Google listing?' },
  { h: 'The live moment (only if they are curious)', t: 'Want to try it with me? Open ChatGPT on your phone and ask: “Who is the best {industry} in {city}?” Whatever it says, it is useful: if you are there, great; if not, that is what the walkthrough is about.' },
  { h: 'Offer and book', t: 'Sam and Tristan, who run the company, do a free 15-minute video walkthrough of the report. No obligation, and they won’t promise rankings. I can see their open times right here: does [first open time] or [second open time] work better? And what email should I send the link and your report to?' },
  { h: 'Voicemail (under 20 seconds)', t: 'Hi {owner}, {caller} with Gleyde Technologies. I ran a free check on how {business} shows up when people ask AI assistants for a {industry} in {city}, and found a couple of things worth fixing. I’ll email the report, or call me back. Thanks!' },
  { h: 'Never say', t: 'Never promise rankings, “page one”, or that ChatGPT will recommend them. Never say we work with or for Google or OpenAI. Never claim to be calling about an existing account. If they ask to not be called again: apologise, tap “Do not call”, and end the call.' },
];
