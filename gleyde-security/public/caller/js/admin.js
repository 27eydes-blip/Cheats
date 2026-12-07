/* Admin: team numbers, callers, export, settings, every lead and the audit log.
   The server checks the admin role on every /admin/* call; hiding the tab is only cosmetic. */
import { api, ApiError } from "./api.js";
import { badgeList, levelLine, setAvatar } from "./art.js";
import { $, clear, el, fmtTime, fmtWhen, setStatus, showFieldErrors, toast } from "./dom.js";
import { FIT_LABEL, leadCard, renderList } from "./leads-ui.js";
import { initImport, loadCities } from "./import.js";
import { leadActions } from "./log.js";

let detailId = null;

const tile = (num, label, gold = false) =>
  el("li", { class: `tile ${gold ? "tile-gold" : ""}`.trim() }, el("span", { class: "tile-num", text: num }), el("span", { class: "tile-label", text: label }));

export function initAdmin() {
  initImport();
  $("#ad-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const status = $("#ad-callers-status");
    try {
      await api.post("admin/callers", { email: f.elements.email.value, first_name: f.elements.first_name.value });
      f.reset();
      showFieldErrors(f, "ad", {});
      setStatus(status, "Caller added. Remember to add their email to the Access policy too.", "ok");
      loadAdmin();
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "ad", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });

  $("#ad-settings").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const status = $("#ad-settings-status");
    try {
      const dollars = f.elements.commission.value.trim();
      await api.post("admin/settings", {
        retention_months: Number(f.elements.retention_months.value), daily_goal: Number(f.elements.daily_goal.value),
        goal_min: Number(f.elements.goal_min.value), goal_max: Number(f.elements.goal_max.value),
        commission_cents: dollars === "" ? 0 : Math.round(Number(dollars) * 100),
      });
      showFieldErrors(f, "ad", {});
      setStatus(status, "Settings saved.", "ok");
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "ad", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });

  $("#ad-export").addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = $("#ad-export-status");
    setStatus(status, "Preparing the export…");
    try {
      const res = await api.post("admin/export", { include_archived: $("#ad-archived").checked });
      const blob = await res.blob();
      const name = (/filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "") || [])[1] || "leads.csv";
      const url = URL.createObjectURL(blob);
      const a = el("a", { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus(status, "Downloaded. The export was recorded in the audit log.", "ok");
      loadAudit();
    } catch (err) {
      setStatus(status, err.message, "err");
    }
  });

  let t;
  $("#ad-search").addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(loadAllLeads, 300);
  });
  $("#ad-flagged").addEventListener("change", loadAllLeads);
}

/* Pipeline by stage and activity by caller (dials per day, last 7 days). */
async function loadPipeline() {
  try {
    const r = await api.get("admin/pipeline");
    const max = Math.max(1, ...r.stages.map((x) => x.count));
    clear($("#ad-stages")).append(...r.stages.map((x) => {
      const bar = el("span", { class: "bar", "aria-hidden": "true" });
      bar.style.width = `${Math.round((x.count / max) * 100)}%`;
      return el("li", {}, el("span", { text: x.label }), el("span", { "aria-hidden": "true" }, bar), el("span", { class: "n", text: String(x.count) }));
    }));
    $("#ad-pipe-note").textContent = `Live leads by their latest outcome. ${r.upcomingAudits} audit${r.upcomingAudits === 1 ? "" : "s"} booked from today on.`;
    clear($("#ad-pipe-head")).append(el("tr", {}, el("th", { scope: "col", text: "Caller" }),
      ...r.stages.map((x) => el("th", { scope: "col", text: x.label })), el("th", { scope: "col", text: "Follow-ups due" })));
    clear($("#ad-pipe-body")).append(...r.callers.map((c) => el("tr", { class: c.active ? "" : "inactive" },
      el("th", { scope: "row", text: c.name }), ...r.stages.map((x) => el("td", { text: String(c.stages[x.id]) })), el("td", { text: String(c.due) }))));
    const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
    clear($("#ad-act-head")).append(el("tr", {}, el("th", { scope: "col", text: "Caller" }),
      ...r.days.map((d) => el("th", { scope: "col", text: dayLabel(d) })), el("th", { scope: "col", text: "Week" })));
    clear($("#ad-act-body")).append(...r.callers.map((c) => el("tr", { class: c.active ? "" : "inactive" },
      el("th", { scope: "row", text: c.name }), ...c.days.map((d) => el("td", { text: String(d.dials) })),
      el("td", { text: `${c.week.dials} / ${c.week.connects} / ${c.week.bookings}` }))));
  } catch (err) {
    clear($("#ad-stages")).append(el("li", { class: "banner banner-err", text: err.message }));
  }
}

export async function loadAdmin() {
  loadPipeline();
  loadCities();
  try {
    const r = await api.get("admin/stats");
    const team = clear($("#ad-team"));
    team.append(
      tile(r.team.callsToday, "Calls today"), tile(r.team.conversationsWeek, "Conversations this week"),
      tile(r.team.checksWeek, "Checks this week"), tile(r.team.auditsWeek, "Audits this week", true),
      tile(r.team.leads, "Live leads"), tile(r.team.archived, "Archived leads"), tile(r.team.dnc, "Do-not-call numbers"),
    );
    const body = clear($("#ad-callers"));
    for (const c of r.callers) {
      const open = el("a", { class: "btn btn-ghost btn-sm", href: `./#caller-${c.id}`, text: "Open", "aria-label": `Open ${c.first_name}'s details` });
      body.append(el("tr", { class: c.active ? "" : "inactive" },
        el("th", { scope: "row" }, el("span", { text: c.first_name }), el("br"), el("span", { class: "muted small", text: c.email })),
        el("td", { text: `${c.today.calls} / ${c.today.conversations}` }),
        el("td", { text: c.week.conversations }),
        el("td", { text: c.week.checks }),
        el("td", { text: c.week.audits }),
        el("td", { text: c.last30.audits }),
        el("td", {}, c.admin ? el("span", { class: "muted small", text: "Admin " }) : c.active ? null : el("span", { class: "muted small", text: "Disabled " }), open)));
    }
    $("#ad-retention").value = r.settings.retention_months;
    $("#ad-goal").value = r.settings.daily_goal;
    $("#ad-goal-min").value = r.settings.goal_min;
    $("#ad-goal-max").value = r.settings.goal_max;
    $("#ad-commission").value = r.settings.commission_cents ? (r.settings.commission_cents / 100).toFixed(2) : "";
  } catch (err) {
    toast(err.message);
  }
  loadAllLeads();
  loadAudit();
}

async function loadAllLeads() {
  const q = $("#ad-search").value.trim();
  try {
    const flagged = $("#ad-flagged").checked;
    const r = await api.get(`leads?archived=1${flagged ? "&flagged=1" : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
    renderList($("#ad-leads"), r.leads.map((l) => leadCard(l, {
      showCaller: true,
      actions: [...leadActions(l, loadAllLeads), ...(l.fit ? [{
        label: "Clear flag",
        onClick: async () => {
          if (!confirm(`Clear the "${FIT_LABEL[l.fit] || l.fit}" flag on ${l.business}? It will go into its caller's queue.`)) return;
          try {
            await api.post(`admin/leads/${l.id}/fit`, { fit: null });
            toast("Flag cleared.");
            loadAllLeads();
          } catch (err) {
            toast(err.message);
          }
        },
      }] : []), {
        label: "Delete lead", kind: "btn-danger",
        onClick: async () => {
          if (!confirm(`Permanently delete ${l.business}? Its do-not-call entry (if any) stays. This is recorded in the audit log.`)) return;
          try {
            await api.del(`admin/leads/${l.id}`);
            toast("Lead deleted.");
            loadAllLeads();
            loadAudit();
          } catch (err) {
            toast(err.message);
          }
        },
      }],
    })), q ? "No leads match." : "No leads yet.");
  } catch (err) {
    toast(err.message);
  }
}

async function loadAudit() {
  try {
    const r = await api.get("admin/audit");
    renderList($("#ad-audit"), r.entries.map((e) => el("li", {},
      el("strong", { text: e.action.replace(/_/g, " ") }), ` · ${e.actor_email} · ${fmtTime(e.at)}`,
      e.target ? ` · ${e.target}` : "", e.detail ? ` · ${e.detail}` : "")), "Nothing recorded yet.");
  } catch (err) {
    toast(err.message);
  }
}

/* ------------------------------------------------------------------ caller detail */
const fact = (dt, dd) => el("div", {}, el("dt", { text: dt }), el("dd", { text: dd }));

function setSwitch(on, isAdmin) {
  const sw = $("#cd-active");
  sw.setAttribute("aria-checked", String(on));
  sw.disabled = isAdmin;
  $("#cd-active-help").textContent = isAdmin
    ? "Admins are set in the CALLER_ADMIN_EMAILS setting and can't be disabled here."
    : on
    ? "They can sign in and use the dashboard."
    : "Disabled: they can't use the dashboard. Their leads stay. Also remove them from the Access policy if they've left.";
}

export async function loadCallerDetail(id) {
  detailId = id;
  try {
    const r = await api.get(`admin/callers/${encodeURIComponent(id)}`);
    const c = r.caller;
    setAvatar($("#cd-avatar"), c.initials);
    $("#h-caller").textContent = c.display_name && c.display_name !== c.first_name ? `${c.name} (${c.first_name})` : c.first_name;
    $("#cd-email").textContent = c.email;
    levelLine($("#cd-level"), r.stats.level);
    setSwitch(c.active, c.admin);
    const f = r.stats.funnel;
    clear($("#cd-tiles")).append(
      tile(f.calls, "Calls, 30 days"), tile(f.conversations, "Conversations"), tile(f.checks, "Checks"), tile(f.audits, "Audits booked", true),
      tile(`${r.stats.followups.onTime}/${r.stats.followups.done}`, "Follow-ups on time"), tile(r.complaints.length, "Complaints"),
    );
    renderList($("#cd-calls"), r.calls.map((k) => el("li", {},
      el("strong", { text: k.outcome_label }), ` · ${k.business || "no lead linked"} · ${fmtTime(k.created_at)}`,
      k.duration_sec ? ` · ${Math.round(k.duration_sec / 60)} min` : "", k.followup_due ? ` · follow-up from ${k.followup_due}` : "")), "No calls logged yet.");
    clear($("#cd-facts")).append(
      fact("Display name", c.display_name || "Not set"),
      fact("Daily goal", c.daily_goal ? String(c.daily_goal) : "Team goal"),
      fact("Working hours", c.work_start ? `${c.work_start} to ${c.work_end}` : "Not set"),
      fact("Bio", c.bio || "None"),
      fact("Live leads", String(c.leads)),
      fact("Last sign-in", fmtWhen(c.signin_at)),
      fact("Previous sign-in", c.prev_signin_at ? fmtWhen(c.prev_signin_at) : "None recorded"),
      fact("Added", fmtTime(c.created_at)),
    );
    renderList($("#cd-practice"), r.practice.map((p) => el("li", {},
      el("strong", { text: `${p.overall}/100` }), ` · ${p.scenario} · honesty ${p.honesty}/10 · ${fmtTime(p.created_at)}`,
      p.summary ? el("p", { class: "muted small", text: p.summary }) : null)), "No practice calls yet.");
    badgeList($("#cd-badges"), r.stats.badges);
    renderList($("#cd-complaints"), r.complaints.map((k) => el("li", {},
      el("span", { text: k.note }), el("br"), el("span", { class: "muted small", text: `${k.recorded_by} · ${fmtTime(k.created_at)} ` }),
      el("button", {
        type: "button", class: "btn btn-sm btn-ghost", text: "Remove", "aria-label": `Remove complaint: ${k.note.slice(0, 40)}`,
        on: {
          click: async () => {
            if (!confirm("Remove this complaint? This is recorded in the audit log.")) return;
            try {
              await api.post(`admin/complaints/${k.id}/remove`, {});
              loadCallerDetail(id);
            } catch (err) {
              toast(err.message);
            }
          },
        },
      }))), "No complaints recorded.");
  } catch (err) {
    $("#h-caller").textContent = "Caller";
    $("#cd-email").textContent = err.message;
  }
}

export function initCallerDetail() {
  $("#cd-active").addEventListener("click", async () => {
    const sw = $("#cd-active");
    const next = sw.getAttribute("aria-checked") !== "true";
    if (!next && !confirm("Disable this caller? They lose access straight away. Their leads stay.")) return;
    sw.disabled = true;
    try {
      await api.post(`admin/callers/${detailId}/active`, { active: next });
      setSwitch(next, false);
      toast(next ? "Caller enabled." : "Caller disabled. Also remove them from the Access policy if they've left.");
    } catch (err) {
      toast(err.message);
    } finally {
      sw.disabled = false;
    }
  });
  $("#cd-complaint-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const status = $("#cd-status");
    try {
      await api.post(`admin/callers/${detailId}/complaints`, { note: f.elements.note.value });
      f.reset();
      showFieldErrors(f, "cd", {});
      setStatus(status, "Complaint recorded.", "ok");
      loadCallerDetail(detailId);
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "cd", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });
}
