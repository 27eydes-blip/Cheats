// Command Center > Owner > Do not call: the National Do Not Call Registry check (server: src/cc/registry.js).
// The FTC's file (about 10 MB for one area code) is read right here in the browser and packed into one bit per
// possible number, so only a small map is sent. The file itself never leaves this computer.

const PREFIXES = 1000, PER_PREFIX = 10000, BYTES = PER_PREFIX / 8;
export const MAX_AREAS = 60; // more than this in one go would use too much memory

// Reads a full list ("313,5551234" on each line; plain 10-digit lines work too). stream: a ReadableStream of
// bytes. Returns { areas: Map(area code -> { bits, numbers }), good, bad }. Throws with words for the owner.
export async function packRegistry(stream, onBytes = () => {}) {
  const areas = new Map();
  let digits = 0, value = 0, other = false, good = 0, bad = 0, read = 0, first = true;
  const endLine = () => {
    if (digits === 10 && !other) {
      const area = Math.floor(value / 1e7), n = value % 1e7;
      if (area >= 200) {
        let a = areas.get(area);
        if (!a) {
          if (areas.size >= MAX_AREAS) throw new Error(`This file has more than ${MAX_AREAS} area codes. Download only the ones you call.`);
          a = { bits: new Uint8Array(PREFIXES * BYTES), numbers: 0 };
          areas.set(area, a);
        }
        const i = n >> 3, bit = 1 << (n & 7);
        if (!(a.bits[i] & bit)) { a.bits[i] |= bit; a.numbers++; }
        good++;
      } else bad++;
    } else if (digits || other) bad++;
    digits = 0; value = 0; other = false;
  };
  const reader = stream.getReader();
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    if (first && chunk.length > 1) {
      first = false;
      if (chunk[0] === 0x50 && chunk[1] === 0x4b) throw new Error('This is a ZIP file. Open it first (double-click it), then pick the text file inside.');
      if (chunk[0] === 0x3c) throw new Error('This is the XML version. Download the flat text file instead.');
    }
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (c >= 48 && c <= 57) { digits++; if (digits <= 10) value = value * 10 + (c - 48); }
      else if (c === 10 || c === 13) endLine();
      // a comma, dash, space or quote between the area code and the number is fine; anything else is not a number
      else if (c !== 44 && c !== 45 && c !== 32 && c !== 34 && c !== 9) other = true;
    }
    read += chunk.length;
    onBytes(read);
  }
  endLine();
  if (!good) throw new Error(bad ? 'This does not look like a full list. On the FTC site choose "Full List" and the flat text file, not a change list.' : 'The file is empty.');
  if (bad > good / 100) throw new Error('Many lines in this file are not phone numbers. On the FTC site choose "Full List" and the flat text file, not a change list.');
  return { areas, good, bad };
}

// one area code as { '200': base64, ... }, only the prefixes that have a number on the list
export function areaPrefixes({ bits }) {
  const out = {};
  for (let p = 0; p < PREFIXES; p++) {
    const part = bits.subarray(p * BYTES, (p + 1) * BYTES);
    if (part.some(Boolean)) out[String(p).padStart(3, '0')] = btoa(String.fromCharCode(...part));
  }
  return out;
}

const newBatch = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function registryPanel({ el, put, api, status, shortDay, todayInput, ask, askFirst }) {
  const d = await api('GET', '/dnc/registry');
  const box = el('div', { class: 'panel', id: 'registry-panel' });
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', id: 'registry-status' });
  const file = el('input', { id: 'registry-file', type: 'file', accept: '.txt,.csv,text/plain,text/csv', multiple: true });
  const day = el('input', { id: 'registry-day', type: 'date', class: 'inline', value: todayInput(), max: todayInput() });
  const list = (a) => a.join(', ');
  const plural = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

  const load = async (btn) => {
    if (!file.files.length) { status(st, 'Pick the file you downloaded first.', false); return; }
    if (!day.value) { status(st, 'Enter the day you downloaded it.', false); return; }
    btn.disabled = true;
    const done = [];
    try {
      const downloadedAt = new Date(`${day.value}T12:00:00`).getTime();
      const packed = [];
      for (const f of file.files) {
        const { areas } = await packRegistry(f.stream(), (n) => { st.className = 'form-status'; st.textContent = `Reading ${f.name}: ${f.size ? Math.round((100 * n) / f.size) : 100}%`; });
        for (const [area, a] of areas) {
          if (a.numbers < d.minNumbers) throw new Error(`The list for ${area} in ${f.name} has only ${plural(a.numbers, 'number')}, so it looks cut off or is a change list. Download the full list again.`);
          packed.push([String(area), a]);
        }
      }
      const codes = packed.map(([a]) => a).sort();
      if (new Set(codes).size !== codes.length) throw new Error('The same area code is in more than one of these files. Pick only the newest one.');
      if (!(await ask({ title: `Load ${plural(codes.length, 'area code')}?`, text: [`${list(codes)}, downloaded ${shortDay(downloadedAt)}.`, 'Every lead we are still trying to reach is checked now, and any number on the list is blocked for everyone. New leads then come only from area codes with a current list.'], yes: 'Load and check' }))) { status(st, 'Nothing was loaded.'); return; }
      for (const [area, a] of packed) {
        const batch = newBatch(), all = Object.entries(areaPrefixes(a));
        for (let i = 0; i < all.length; i += d.prefixesPerPart) {
          st.textContent = `Saving ${area}: ${Math.round((100 * i) / all.length)}%`;
          await api('POST', '/dnc/registry/part', { areaCode: area, batch, prefixes: Object.fromEntries(all.slice(i, i + d.prefixesPerPart)) });
        }
        st.textContent = `Checking our leads in ${area}`;
        done.push(await api('POST', '/dnc/registry/finish', { areaCode: area, batch, numbers: a.numbers, downloadedAt }));
      }
      const fresh = await registryPanel({ el, put, api, status, shortDay, todayInput, ask, askFirst });
      box.replaceWith(fresh);
      const sum = (k) => done.reduce((n, r) => n + r[k], 0);
      status(fresh.querySelector('#registry-status'), `Loaded ${list(codes)}. Checked ${plural(sum('checked'), 'open lead')}: ${sum('blocked')} on the registry and now blocked.`);
    } catch (e) {
      status(st, `${done.length ? `${list(done.map((r) => r.areaCode))} loaded. ` : ''}${e.message}`, false);
    } finally { btn.disabled = false; }
  };

  put(box, el('h2', { text: 'National Do Not Call Registry' }),
    el('p', { class: 'small', id: 'registry-summary', text: !d.areas.length
      ? 'No list is loaded yet, so numbers are not being checked against the registry.'
      : d.areas.some((a) => a.fresh)
        ? `New leads are checked before a caller sees them${d.onlyCheckedAreas ? ', and come only from the current area codes below (and toll-free numbers)' : ''}. Load a new list at least every ${d.goodForDays} days.`
        : `Every list below is more than ${d.goodForDays} days old. Numbers they contain stay blocked, but new leads are not being checked against a current list. Load new ones.` }),
    d.areas.length ? el('table', { class: 'tbl' }, el('caption', { class: 'sr-only', text: 'Loaded area codes' }),
      el('thead', {}, el('tr', {}, ['Area code', 'Numbers on the list', 'Our leads blocked', 'Downloaded', 'Good until'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, d.areas.map((a) => el('tr', {}, el('td', { text: a.areaCode }), el('td', { text: a.numbers.toLocaleString('en-US') }), el('td', { text: String(a.blocked) }), el('td', { text: shortDay(a.downloadedAt) }),
        el('td', { class: a.fresh ? null : 'warn', text: a.fresh ? shortDay(a.goodUntil) : `Too old since ${shortDay(a.goodUntil)}` }))))) : null,
    el('details', { class: 'mt-1' }, el('summary', { text: 'How to get the list (free for five area codes)' }), el('ol', {},
      el('li', {}, 'Open ', el('a', { href: d.siteUrl, target: '_blank', rel: 'noopener', text: 'telemarketing.donotcall.gov' }), ' and create a profile for Gleyde Technologies, LLC as a seller. It asks for the company’s EIN. This is done once.'),
      el('li', { text: `Subscribe to five area codes. The first five each year are free. Good ones to start with: ${list(d.suggested)}.` }),
      el('li', { text: 'Download the Full List as a flat text file. If it arrives as a ZIP, open it first.' }),
      el('li', { text: 'Pick the file here. It is read on this computer, and only a small map of the numbers is saved.' }))),
    el('div', { class: 'row mt-1' }, el('label', { for: 'registry-file', text: 'Full list file' }), file, el('label', { for: 'registry-day', text: 'Downloaded on' }), day,
      el('button', { class: 'btn small', type: 'button', id: 'registry-go', text: 'Load the list', onclick: (e) => load(e.currentTarget) })), st,
    el('p', { class: 'small muted', text: 'The registry covers personal numbers. A call to a business is outside it, but an owner’s listed number can be their own cell, so we check. This lowers the risk and is not legal advice.' }));
  return box;
}
