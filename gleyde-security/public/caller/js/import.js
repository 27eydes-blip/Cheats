/* Admin: import leads from CSV, and move cities between callers.
   The browser only reads the files and shows the server's answer. Every rule (validation,
   dedupe, flags, the city split) runs on the server, and nothing is saved until the admin
   presses Import after the preview. */
import { api, ApiError } from "./api.js";
import { rowsFromFile } from "./csv-read.js";
import { $, clear, el, setStatus, showFieldErrors } from "./dom.js";

const LIST_LABEL = { financial: "Financial", realestate: "Real estate", healthcare: "Healthcare" };
const MAX_FILE = 5 * 1024 * 1024;

let pending = null; // { rows, caller_ids, expect }

const td = (text) => el("td", { text: String(text) });

function renderPreview(r) {
  const box = clear($("#ad-import-preview"));
  const c = r.counts;
  box.hidden = false;
  box.append(
    el("h4", { text: "Preview: nothing saved yet" }),
    el("ul", { class: "tiles" },
      ...[[c.rows, "Rows read"], [c.callable, "Leads to call"], [c.flaggedLarge, "Likely not a fit"], [c.flaggedReview, "Held for review"], [c.noWebsite, "No website (ranked lower)"], [c.dropped, "Dropped"]]
        .map(([n, label]) => el("li", { class: "tile" }, el("span", { class: "tile-num", text: String(n) }), el("span", { class: "tile-label", text: label })))),
  );
  const table = (caption, head, rows) => el("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": caption },
    el("table", { class: "table" }, el("caption", { text: caption }),
      el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col", text: h })))), el("tbody", {}, ...rows)));
  box.append(table("By list", ["List", "Rows", "Loaded", "To call", "Flagged", "No website"],
    Object.entries(c.perList).map(([k, v]) => el("tr", {}, el("th", { scope: "row", text: LIST_LABEL[k] }), td(v.rows), td(v.loaded), td(v.callable), td(v.flagged), td(v.noWebsite)))));
  box.append(table("By caller", ["Caller", "Cities", "To call", "Financial", "Real estate", "Healthcare", "Flagged"],
    c.perCaller.map((p) => el("tr", {}, el("th", { scope: "row", text: p.name }), td(p.cities), td(p.callable), td(p.byList.financial), td(p.byList.realestate), td(p.byList.healthcare), td(p.flagged)))));
  box.append(table("Cities, nearest first", ["City", "Miles", "Caller", "To call", "All"],
    r.cities.map((x) => el("tr", {}, el("th", { scope: "row", text: x.city }), td(x.miles), td(`${x.caller || "?"}${x.kept ? " (already theirs)" : ""}`), td(x.callable), td(x.leads)))));
  const reasons = Object.entries(c.reasons).filter(([, n]) => n);
  const labels = Object.fromEntries(r.dropped.map((d) => [d.reason, d.label]));
  if (reasons.length) box.append(el("p", { text: `Dropped: ${reasons.map(([k, n]) => `${labels[k] || k} ${n}`).join(", ")}.` }));
  if (r.flagged.length) {
    box.append(table("Flagged, kept but not queued", ["Business", "List", "City", "Why"],
      r.flagged.map((f) => el("tr", {}, el("th", { scope: "row", text: f.business }), td(LIST_LABEL[f.list]), td(f.city), td(f.reason)))));
  }
  if (r.dropped.length) {
    const det = el("details", {}, el("summary", { text: `Every dropped row (${r.dropped.length})` }));
    det.append(table("Dropped rows", ["Row", "Business", "List", "City", "Reason"],
      r.dropped.map((d) => el("tr", {}, td(d.line), el("th", { scope: "row", text: d.business || "(blank)" }), td(LIST_LABEL[d.list] || ""), td(d.city),
        td(`${d.label}${d.keptBusiness ? ` (kept: ${d.keptBusiness})` : ""}`)))));
    box.append(det);
  }
}

async function readFiles(input) {
  const rows = [];
  for (const f of input.files) {
    if (f.size > MAX_FILE) return { error: `${f.name} is larger than 5 MB.` };
    const res = rowsFromFile(f.name, await f.text());
    if (res.error) return { error: res.error };
    rows.push(...res.rows);
  }
  return { rows };
}

export function initImport() {
  const form = $("#ad-import");
  const status = $("#ad-import-status");
  const go = $("#ad-import-go");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    pending = null;
    go.hidden = true;
    $("#ad-import-preview").hidden = true;
    const errors = {};
    const input = form.elements.files;
    if (!input.files.length) errors.files = "Choose at least one CSV file.";
    const caller_ids = [...form.querySelectorAll('input[name="import_caller"]:checked')].map((x) => Number(x.value));
    if (!caller_ids.length) errors.callers = "Pick at least one caller.";
    showFieldErrors(form, "ad", errors);
    if (Object.keys(errors).length) return setStatus(status, "Please fix the highlighted fields.", "err");
    setStatus(status, "Reading the files…");
    const read = await readFiles(input);
    if (read.error) return setStatus(status, read.error, "err");
    setStatus(status, `Checking ${read.rows.length} rows…`);
    try {
      const r = await api.post("admin/import/preview", { rows: read.rows, caller_ids });
      renderPreview(r);
      pending = { rows: read.rows, caller_ids, expect: r.counts.loaded };
      go.hidden = r.counts.loaded === 0;
      go.textContent = `Import ${r.counts.loaded} leads`;
      setStatus(status, r.counts.loaded ? "Check the preview, then press Import." : "Nothing new to import.", "ok");
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(form, "ad", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });
  go.addEventListener("click", async () => {
    if (!pending) return;
    if (!confirm(`Import ${pending.expect} leads? Existing leads won't be changed.`)) return;
    go.disabled = true;
    setStatus(status, "Importing…");
    try {
      const r = await api.post("admin/import/commit", { ...pending, confirm: true });
      setStatus(status, `Imported ${r.inserted} leads${r.skipped ? ` (${r.skipped} skipped because they appeared meanwhile)` : ""}. Recorded in the audit log.`, "ok");
      pending = null;
      go.hidden = true;
      form.reset();
      loadCities();
    } catch (err) {
      setStatus(status, err.message, "err");
    } finally {
      go.disabled = false;
    }
  });
}

export async function loadCities() {
  const body = $("#ad-cities");
  const status = $("#ad-cities-status");
  try {
    const r = await api.get("admin/cities");
    const pick = clear($("#ad-import-callers"));
    pick.append(...r.callers.map((c) => el("label", { class: "chip" },
      el("input", { type: "checkbox", name: "import_caller", value: String(c.id) }), ` ${c.name}`)));
    clear(body);
    if (!r.cities.length) body.append(el("tr", {}, el("td", { colspan: "4", class: "muted", text: "No imported leads yet." })));
    for (const city of r.cities) {
      const sel = el("select", { "aria-label": `Move ${city.city} to` },
        el("option", { value: "", text: "Choose…" }), ...r.callers.map((c) => el("option", { value: String(c.id), text: c.name })));
      const btn = el("button", { type: "button", class: "btn btn-sm btn-ghost", text: "Move", "aria-label": `Move ${city.city}` });
      btn.addEventListener("click", async () => {
        if (!sel.value) return setStatus(status, `Pick who should get ${city.city}.`, "err");
        try {
          const res = await api.post("admin/cities/assign", { city: city.city, caller_id: Number(sel.value) });
          setStatus(status, `${city.city}: ${res.moved} leads moved to ${res.caller}.`, "ok");
          loadCities();
        } catch (err) {
          setStatus(status, err.message, "err");
        }
      });
      body.append(el("tr", {},
        el("th", { scope: "row", text: city.city }), td(city.miles ?? ""),
        td(city.owners.map((o) => `${o.name} (${o.leads}, ${o.fresh})`).join(", ")),
        el("td", {}, sel, " ", btn)));
    }
  } catch (err) {
    setStatus(status, err.message, "err");
  }
}
