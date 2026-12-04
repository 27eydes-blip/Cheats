/* CSV export that is safe to open in Excel, Google Sheets or Numbers.

   Spreadsheet formula injection: a cell starting with = + - @ (or a tab / line break,
   which some apps strip first) is run as a formula, so a lead named "=HYPERLINK(...)"
   could leak data or run commands when an admin opens the export. Such cells get a leading
   apostrophe, which spreadsheets show as plain text. Every cell is also quoted. */

const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/; // includes full-width = + - @

export function csvCell(value) {
  let s = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`; // checked before line endings are normalized
  s = s.replace(/\r\n?/g, "\n");
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c.key])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM so Excel reads UTF-8 correctly
}
