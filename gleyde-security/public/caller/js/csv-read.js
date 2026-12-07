/* Reads lead-list CSV files in the browser. Pure functions (no DOM), so they are unit tested.
   The server still validates every row; this only turns files into rows. */

/* RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const HEADERS = {
  business: "business", niche: "niche", address: "address", phone: "phone", email: "email", website: "website", owner: "owner",
  "what i saw on the site": "note", note: "note", list: "list", "list name": "list", city: "city", "city tab": "city", miles: "miles", distance: "miles",
};

/* Google names a tab download "<spreadsheet title> - <tab title>.csv". */
export function sourceFromName(name) {
  const m = /^(.*) - ([^-]+\(\d{1,3}\s*mi\))(?: \(\d+\))?\.csv$/i.exec(name || "");
  if (!m) return {};
  const t = m[1].toLowerCase();
  const list = t.includes("financial") ? "Financial" : t.includes("real estate") ? "Real estate" : t.includes("healthcare") ? "Healthcare" : "";
  return { list, city: m[2].trim() };
}

/* -> { rows } or { error }. */
export function rowsFromFile(name, text) {
  const table = parseCsv(text);
  if (table.length < 2) return { error: `${name}: no lead rows.` };
  const keys = table[0].map((h) => HEADERS[h.trim().toLowerCase()] || null);
  if (!keys.includes("business") || !keys.includes("phone")) return { error: `${name}: the first row must be the column names (Business, Phone, ...).` };
  const src = sourceFromName(name);
  const rows = table.slice(1).map((cells) => {
    const r = { list: src.list || "", city: src.city || "" };
    keys.forEach((k, i) => { if (k) r[k] = cells[i] ?? ""; });
    return r;
  });
  return { rows };
}
