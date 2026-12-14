// Small, dependency-free HTML helpers for the audit. They run in Workers and in Node tests.
// They read HTML as text (no script execution), so a site that only renders its content with
// JavaScript shows up as "thin": which is also roughly what many AI crawlers see.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•' };

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const clean = (s) => decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

export function stripNonContent(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

export function attr(tag, name) {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = re.exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

export function tags(html, name) {
  return [...String(html).matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
}

export function title(html) {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? clean(m[1]) : '';
}

export function meta(html, key) {
  for (const t of tags(html, 'meta')) {
    const n = (attr(t, 'name') || attr(t, 'property') || attr(t, 'http-equiv') || '').toLowerCase();
    if (n === key.toLowerCase()) return attr(t, 'content') || '';
  }
  return null;
}

export function canonical(html) {
  for (const t of tags(html, 'link')) if ((attr(t, 'rel') || '').toLowerCase().split(/\s+/).includes('canonical')) return attr(t, 'href');
  return null;
}

// [{ ok, data, error }] for every <script type="application/ld+json">
export function jsonLd(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const m of String(html).matchAll(re)) {
    const type = (attr('<x ' + m[1] + '>', 'type') || '').toLowerCase().trim();
    if (type !== 'application/ld+json') continue;
    const raw = m[2].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try { out.push({ ok: true, data: JSON.parse(raw) }); } catch (e) {
      const error = String(e.message || e).slice(0, 140);
      // Many site builders emit raw line breaks inside strings or a trailing comma. That is a real
      // error (strict readers skip the block), but the facts in it are still there, so we read a
      // repaired copy and the checks say the facts sit in a broken block, instead of saying the
      // markup does not exist.
      try { out.push({ ok: true, repaired: true, error, data: JSON.parse(repairJson(raw)) }); } catch { out.push({ ok: false, error }); }
    }
  }
  return out;
}

// raw control characters inside strings -> spaces; trailing commas before } or ] removed
export function repairJson(raw) {
  let out = '', inStr = false, esc = false;
  for (const ch of String(raw)) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      else if (ch < ' ') { out += ' '; continue; }
    } else if (ch === '"') inStr = true;
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

// microdata itemtype URLs (schema.org/LocalBusiness etc.), as a fallback signal
export function microdataTypes(html) {
  return [...String(html).matchAll(/itemtype\s*=\s*["']https?:\/\/schema\.org\/([A-Za-z]+)["']/gi)].map((m) => m[1]);
}

export function links(html, base) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const m of stripNonContent(html).matchAll(re)) {
    const href = attr('<a ' + m[1] + '>', 'href');
    if (!href) continue;
    let abs = null;
    try { abs = new URL(href.trim(), base); } catch { /* skip */ }
    out.push({ href: href.trim(), url: abs, text: clean(m[2]) || attr('<a ' + m[1] + '>', 'aria-label') || attr('<a ' + m[1] + '>', 'title') || '' });
  }
  return out;
}

export function headings(html) {
  const out = [];
  for (const m of stripNonContent(html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) out.push({ level: Number(m[1]), text: clean(m[2]) });
  return out;
}

export function paragraphs(html) {
  return [...stripNonContent(bodyOf(html)).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)].map((m) => clean(m[1])).filter(Boolean);
}

export function bodyOf(html) {
  const m = /<body\b[^>]*>([\s\S]*)<\/body\s*>/i.exec(html);
  return m ? m[1] : String(html);
}

// main content only when a <main> exists (skips nav and footer boilerplate)
export function mainOf(html) {
  const m = /<main\b[^>]*>([\s\S]*?)<\/main\s*>/i.exec(html);
  return m ? m[1] : bodyOf(html);
}

export function visibleText(html) {
  return clean(stripNonContent(bodyOf(html)));
}

export function footerText(html) {
  const s = stripNonContent(html);
  const m = /<footer\b[^>]*>([\s\S]*?)<\/footer\s*>/i.exec(s);
  if (m) return clean(m[1]);
  const t = clean(bodyOf(s));
  return t.slice(Math.floor(t.length * 0.8)); // no <footer>: the last fifth of the page
}

export const words = (text) => (String(text).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []);
