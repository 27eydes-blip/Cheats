// CSV import for the lead pipeline. RFC 4180 parsing (quotes, escaped quotes, newlines in fields),
// flexible headers, validation and de-duplication. Pure functions; the API does the inserts.

import { normPhone } from '../audit/extract.js';
import { timezoneForState } from '../compliance.js';

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"' && field === '') q = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const ALIASES = {
  business: ['business', 'business name', 'company', 'company name', 'name', 'account'],
  owner: ['owner', 'owner name', 'contact', 'contact name', 'first name', 'decision maker'],
  phone: ['phone', 'phone number', 'telephone', 'tel', 'mobile', 'number'],
  website: ['website', 'url', 'site', 'web', 'domain'],
  city: ['city', 'town'],
  state: ['state', 'st', 'region', 'province'],
  industry: ['industry', 'category', 'niche', 'type', 'vertical'],
  email: ['email', 'e-mail', 'email address'],
};

export function mapHeaders(header) {
  const idx = {};
  header.forEach((h, i) => {
    const k = h.trim().toLowerCase().replace(/[_]+/g, ' ');
    for (const [field, names] of Object.entries(ALIASES)) if (idx[field] === undefined && names.includes(k)) idx[field] = i;
  });
  return idx;
}

const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// spreadsheet formula injection guard for anything we may export again later
const noFormula = (v) => (/^[=+\-@\t\r]/.test(v) ? "'" + v : v);

// -> { leads: [...], errors: [{ line, reason }], missingColumns }
export function leadsFromCsv(text, { maxRows = 5000 } = {}) {
  const rows = parseCsv(text);
  if (!rows.length) return { leads: [], errors: [{ line: 1, reason: 'The file is empty.' }], missingColumns: [] };
  const idx = mapHeaders(rows[0]);
  const missingColumns = ['business', 'phone'].filter((k) => idx[k] === undefined);
  if (missingColumns.length) return { leads: [], errors: [], missingColumns };
  const leads = [], errors = [];
  const seen = new Set();
  for (let i = 1; i < rows.length && i <= maxRows; i++) {
    const r = rows[i];
    const get = (k, n = 200) => (idx[k] === undefined ? '' : noFormula(clean(r[idx[k]], n)));
    const business = get('business', 160);
    const phoneRaw = get('phone', 40);
    const phone = normPhone(phoneRaw);
    if (!business) { errors.push({ line: i + 1, reason: 'missing business name' }); continue; }
    if (!phone) { errors.push({ line: i + 1, reason: `no valid 10-digit phone (“${phoneRaw}”)` }); continue; }
    if (seen.has(phone)) { errors.push({ line: i + 1, reason: 'duplicate phone in this file' }); continue; }
    seen.add(phone);
    let website = get('website', 300);
    if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website.replace(/^\/+/, '');
    const state = get('state', 20).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
    leads.push({ business, owner: get('owner', 120), phone: phoneRaw, phone_norm: phone, website, city: get('city', 80), state, timezone: timezoneForState(state), industry: get('industry', 80), email: get('email', 200).toLowerCase() });
  }
  if (rows.length - 1 > maxRows) errors.push({ line: maxRows + 2, reason: `only the first ${maxRows} rows are imported at once` });
  return { leads, errors, missingColumns };
}
