// robots.txt parser and matcher (RFC 9309, the rules Google and OpenAI document):
// the group whose user-agent matches the bot's product token wins over "*"; inside a group, the
// longest matching rule wins, and Allow wins a tie. "*" and "$" wildcards are supported.

export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let cur = null, lastWasAgent = false;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const val = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (key === 'allow' || key === 'disallow') {
      if (cur) cur.rules.push({ allow: key === 'allow', path: val });
      lastWasAgent = false;
    } else if (key === 'sitemap') {
      if (val) sitemaps.push(val);
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return { groups, sitemaps };
}

function groupFor(parsed, bot) {
  const token = bot.toLowerCase();
  const exact = parsed.groups.filter((g) => g.agents.includes(token));
  if (exact.length) return { rules: exact.flatMap((g) => g.rules), matched: token };
  const star = parsed.groups.filter((g) => g.agents.includes('*'));
  if (star.length) return { rules: star.flatMap((g) => g.rules), matched: '*' };
  return { rules: [], matched: null };
}

function ruleMatches(rulePath, path) {
  if (rulePath === '') return false;
  let re = '';
  for (const ch of rulePath) re += ch === '*' ? '.*' : ch === '$' ? '$' : ch.replace(/[.+?^{}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + re).test(path);
}

// -> { allowed, matchedAgent, rule }
export function isAllowed(parsed, bot, path = '/') {
  const { rules, matched } = groupFor(parsed, bot);
  let best = null;
  for (const r of rules) {
    if (!ruleMatches(r.path, path)) continue;
    const len = r.path.length; // longest (most specific) rule wins
    if (!best || len > best.len || (len === best.len && r.allow && !best.rule.allow)) best = { len, rule: r };
  }
  return { allowed: !best || best.rule.allow, matchedAgent: matched, rule: best ? best.rule : null };
}

// The crawlers we report on. `why` is shown to the visitor, kept factual.
export const AI_BOTS = [
  { token: 'GPTBot', owner: 'OpenAI', why: 'OpenAI’s crawler for training its models.' },
  { token: 'OAI-SearchBot', owner: 'OpenAI', why: 'Lets your pages appear as sources in ChatGPT search answers.' },
  { token: 'ChatGPT-User', owner: 'OpenAI', why: 'Fetches your page when a ChatGPT user asks about it.' },
  { token: 'PerplexityBot', owner: 'Perplexity', why: 'Indexes pages that Perplexity cites in its answers.' },
  { token: 'ClaudeBot', owner: 'Anthropic', why: 'Anthropic’s crawler for Claude.' },
  { token: 'Google-Extended', owner: 'Google', why: 'Controls use of your content for Gemini. It does not affect Google Search or AI Overviews.' },
  { token: 'Googlebot', owner: 'Google', why: 'Google Search, including AI Overviews. Blocking it removes you from Google.' },
  { token: 'Bingbot', owner: 'Microsoft', why: 'Bing search, which also feeds Copilot and some ChatGPT search results.' },
];
