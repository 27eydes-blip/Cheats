/* Lead log: the fast post-call form, plus the caller's own leads. */
import { api, ApiError } from "./api.js";
import { $, el, setStatus, showFieldErrors, toast } from "./dom.js";
import { leadCard, openEmailDrafts, renderList, watchDnc } from "./leads-ui.js";
import { go, markStale, state } from "./state.js";

const form = () => $("#lead-form");
let dncRun = null;

function syncDnc() {
  const dnc = form().elements.outcome.value === "do_not_call";
  $("#lf-dnc-note").hidden = !dnc;
  $("#lf-dnc-box").checked = dnc;
}

export function initLog() {
  const f = form();
  const industry = $("#lf-industry");
  for (const [v, label] of Object.entries(state.me.industries)) industry.append(el("option", { value: v, text: label }));
  const st = $("#lf-state");
  for (const [v, label] of Object.entries(state.me.states || {})) st.append(el("option", { value: v, text: label }));
  const chips = $("#lf-outcomes");
  for (const [v, label] of Object.entries(state.me.outcomes)) {
    chips.append(el("label", { class: `chip ${v === "do_not_call" ? "chip-dnc" : ""}` },
      el("input", { type: "radio", name: "outcome", value: v, required: true }),
      el("span", { text: label })));
  }
  chips.addEventListener("change", syncDnc);
  /* The do-not-call checkbox and the "Do not call" outcome are the same choice: keep them in step. */
  $("#lf-dnc-box").addEventListener("change", (e) => {
    const radio = f.querySelector('input[name="outcome"][value="do_not_call"]');
    if (e.target.checked) radio.checked = true;
    else if (radio.checked) radio.checked = false;
    syncDnc();
  });
  dncRun = watchDnc($("#lf-phone"), $("#lf-dnc"));

  f.addEventListener("reset", () => {
    setTimeout(() => {
      $("#lf-editing").hidden = true;
      $("#lf-id").value = "";
      $("#lf-duration").value = "";
      $("#lf-dnc").textContent = "";
      $("#lf-dnc-note").hidden = true;
      $("#lf-dnc-box").checked = false;
      showFieldErrors(f, "lf", {});
      setStatus($("#lf-status"), "");
    });
  });

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#lf-save");
    const status = $("#lf-status");
    const data = Object.fromEntries(new FormData(f));
    for (const k of Object.keys(data)) if (data[k] === "") delete data[k];
    if (data.priority) data.priority = Number(data.priority);
    if (data.duration_sec) data.duration_sec = Number(data.duration_sec);
    if (data.id) data.id = Number(data.id);
    if (!data.outcome) {
      showFieldErrors(f, "lf", { outcome: "Please pick an outcome." });
      $("#lf-outcomes input")?.focus();
      return;
    }
    btn.disabled = true;
    setStatus(status, "Saving…");
    try {
      const r = await api.post("leads", data);
      f.reset();
      markStale("today", "welcome", "followups", "wins", "admin", "stats");
      const msg = r.deduped ? "Saved to the existing lead for this number." : "Saved.";
      setTimeout(() => setStatus(status, r.redacted ? `${msg} We removed something from the notes that looked like a ${r.redactedKinds.join(" or ")}.` : msg, "ok"), 10);
      toast(r.lead.outcome === "audit_booked" ? "Audit booked. Brilliant work." : msg);
      loadLeads();
    } catch (err) {
      if (err instanceof ApiError) {
        showFieldErrors(f, "lf", err.body.fields || {});
        if (err.body.code === "dnc") {
          const s = $("#lf-dnc");
          s.className = "dnc-status blocked";
          s.textContent = err.message;
        }
      }
      setStatus(status, err.message, "err");
    } finally {
      btn.disabled = false;
    }
  });

  let t;
  $("#lead-search").addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(loadLeads, 300);
  });
}

/* Fills the form (from a check, the live call timer, a follow-up or an existing lead). */
export function prefillLog(values = {}) {
  const f = form();
  f.reset();
  setTimeout(() => {
    for (const [k, v] of Object.entries(values)) {
      if (v === null || v === undefined) continue;
      const input = f.elements.namedItem(k);
      if (!input) continue;
      if (k === "outcome") {
        const radio = f.querySelector(`input[name="outcome"][value="${CSS.escape(String(v))}"]`);
        if (radio) radio.checked = true;
      } else input.value = String(v);
    }
    syncDnc();
    if (values.id) {
      const ed = $("#lf-editing");
      ed.textContent = `Logging a new call for ${values.business || "this lead"}`;
      ed.hidden = false;
    }
    if (values.phone) dncRun?.();
  }, 0);
  go("log");
}

/* A lead as log-form values. A follow-up that's due (or overdue) is what this call
   completes, so it isn't carried over; the caller picks a new date if they want one. */
export function leadToForm(lead, today = state.me?.today) {
  const keepFollow = lead.follow_up_on && today && lead.follow_up_on > today;
  return {
    id: lead.id, business: lead.business, contact_name: lead.contact_name, phone: lead.phone_display, website: lead.website,
    industry: lead.industry, grade: lead.grade, next_step: lead.next_step, priority: lead.priority, state: lead.state,
    booked_for: lead.outcome === "audit_booked" ? lead.booked_for : null,
    follow_up_on: keepFollow ? lead.follow_up_on : null, follow_up_at: keepFollow ? lead.follow_up_at : null,
  };
}

export function leadActions(lead, reload) {
  const actions = [];
  if (lead.outcome !== "do_not_call") actions.push({ label: "Log call", kind: "btn-gold", onClick: () => prefillLog(leadToForm(lead)) });
  actions.push({ label: "Email", onClick: () => openEmailDrafts(lead.id) });
  if (lead.notes) {
    actions.push({
      label: "Delete my notes",
      onClick: async () => {
        if (!confirm(`Delete the notes on ${lead.business}? This can't be undone.`)) return;
        try {
          await api.post(`leads/${lead.id}/notes-delete`, {});
          toast("Notes deleted.");
          reload();
        } catch (err) {
          toast(err.message);
        }
      },
    });
  }
  return actions;
}

export async function loadLeads() {
  const ul = $("#leads");
  const q = $("#lead-search").value.trim();
  try {
    const r = await api.get(`leads?mine=1${q ? `&q=${encodeURIComponent(q)}` : ""}`);
    renderList(ul, r.leads.map((l) => leadCard(l, { actions: leadActions(l, loadLeads) })), q ? "No leads match that search." : "No leads yet. Log your first call above.");
  } catch (err) {
    renderList(ul, [el("li", { class: "banner banner-err", text: err.message })], "");
  }
}
