/* Pieces shared by the lead log, follow-ups and admin: the do-not-call warning,
   a lead card, and the follow-up email drafts. */
import { api, ApiError } from "./api.js";
import { $, ago, clear, copyText, el, toast } from "./dom.js";
import { go, setActiveLead, state } from "./state.js";

/* Live do-not-call check for a phone input. Shows a loud warning when blocked. */
export function watchDnc(input, status) {
  let timer;
  let seq = 0;
  const run = async () => {
    const value = input.value.trim();
    const digits = value.replace(/\D/g, "");
    if (digits.length < 10) {
      status.textContent = "";
      status.className = "dnc-status";
      return;
    }
    const mine = ++seq;
    try {
      const r = await api.get(`dnc/check?phone=${encodeURIComponent(value)}`);
      if (mine !== seq) return;
      status.className = `dnc-status ${r.blocked ? "blocked" : "clear"}`;
      status.textContent = r.blocked
        ? `Do not call: ${r.phone} is on the team's do-not-call list. Don't dial this number.`
        : `${r.phone} is not on the do-not-call list.`;
    } catch (err) {
      if (mine !== seq) return;
      status.className = "dnc-status";
      status.textContent = err instanceof ApiError && err.status === 422 ? err.message : "";
    }
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(run, 400);
  });
  input.addEventListener("blur", run);
  return run;
}

const outcomeLabel = (o) => state.me?.outcomes?.[o] || o;
const industryLabel = (i) => state.me?.industries?.[i] || "";
const PRIORITY = { 1: "High", 2: "Normal", 3: "Low" };
const LIST_LABEL = { financial: "Financial", realestate: "Real estate", healthcare: "Healthcare" };
export const FIT_LABEL = { large_firm: "Likely not a fit", review: "Held for review" };

/* Imported-lead details: list and niche, city tab with miles, and the note from the list. */
export function sourceLines(lead) {
  const where = [lead.list_name ? LIST_LABEL[lead.list_name] : null, lead.niche,
    lead.city ? `${lead.city}${Number.isFinite(lead.distance_mi) ? ` (${lead.distance_mi} mi)` : ""}` : null].filter(Boolean).join(" · ");
  return [
    where ? el("p", { class: "lead-meta", text: where }) : null,
    lead.address ? el("p", { class: "lead-meta", text: lead.address }) : null,
    lead.list_name && !lead.website ? el("p", { class: "lead-meta", text: "No website: nothing to check before the call" }) : null,
    lead.site_note ? el("p", { class: "lead-notes", text: `What we saw on the site: ${lead.site_note}` }) : null,
  ].filter(Boolean);
}

/* A lead card. `actions` is a list of { label, onClick, kind }. */
export function leadCard(lead, { actions = [], showCaller = false, extraBadges = [] } = {}) {
  const badges = [
    el("span", { class: `badge ${lead.outcome === "audit_booked" ? "badge-gold" : lead.outcome === "do_not_call" ? "badge-red" : ""}`, text: lead.fresh ? "New" : outcomeLabel(lead.outcome) }),
    lead.fit ? el("span", { class: "badge badge-red", text: FIT_LABEL[lead.fit] || lead.fit }) : null,
    lead.grade ? el("span", { class: "badge", text: `Grade ${lead.grade}` }) : null,
    ...extraBadges,
  ];
  const meta = [
    lead.contact_name,
    industryLabel(lead.industry),
    lead.website,
    showCaller && lead.caller_name ? `Caller: ${lead.caller_name}` : null,
  ].filter(Boolean).join(" · ");
  const follow = lead.follow_up_on
    ? `Follow up ${lead.follow_up_on}${lead.follow_up_at ? ` at ${lead.follow_up_at}` : ""} · ${PRIORITY[lead.priority] || "Normal"} priority`
    : null;
  return el("li", { class: "lead" },
    el("div", { class: "lead-top" },
      el("span", { class: "lead-name", text: lead.business }),
      el("span", {}, ...badges.filter(Boolean).flatMap((b) => [b, " "])),
    ),
    meta ? el("p", { class: "lead-meta", text: meta }) : null,
    ...sourceLines(lead),
    lead.outcome === "do_not_call"
      ? el("p", { class: "lead-meta", text: `${lead.phone_display} · do not call` })
      : el("a", {
        class: "tel", href: `tel:${lead.phone}`, text: lead.phone_display,
        // Dialling a lead opens the live-call screen with that lead ready for one-tap logging.
        on: { click: () => { setActiveLead(lead); go("call"); } },
      }),
    lead.next_step ? el("p", { class: "lead-meta", text: `Next: ${lead.next_step}` }) : null,
    follow ? el("p", { class: "lead-meta", text: follow }) : null,
    lead.notes ? el("p", { class: "lead-notes", text: lead.notes }) : null,
    el("p", { class: "lead-meta", text: `Updated ${ago(lead.updated_at)}${lead.archived ? " · archived" : ""}` }),
    actions.length
      ? el("div", { class: "actions" }, ...actions.map((a) =>
        el("button", { type: "button", class: `btn btn-sm ${a.kind || "btn-ghost"}`, text: a.label, "aria-label": `${a.label}: ${lead.business}`, on: { click: a.onClick } })))
      : null,
  );
}

export function renderList(ul, items, emptyText) {
  clear(ul);
  ul.removeAttribute("aria-busy");
  if (!items.length) ul.append(el("li", { class: "empty", text: emptyText }));
  else ul.append(...items);
}

/* ---------------------------------------------------------------- email drafts */
export async function openEmailDrafts(leadId) {
  const dialog = $("#email-dialog");
  const box = clear($("#email-drafts"));
  box.append(el("span", { class: "skel skel-row", "aria-hidden": "true" }));
  if (!dialog.open) dialog.showModal();
  try {
    const r = await api.get(`templates?lead=${encodeURIComponent(leadId)}`);
    clear(box);
    box.append(el("p", { class: "muted", text: `For ${r.lead.business}.${r.hasCheck ? "" : " Run a check for them to get the findings draft."}` }));
    r.drafts.forEach((d, i) => {
      const sid = `draft-${i}-subject`;
      const bid = `draft-${i}-body`;
      box.append(el("div", { class: "draft" },
        el("h3", { text: d.label }),
        el("div", { class: "field" }, el("label", { for: sid, text: "Subject" }), el("input", { id: sid, type: "text", readonly: true, value: d.subject })),
        el("div", { class: "field" }, el("label", { for: bid, text: "Email" }), (() => {
          const t = el("textarea", { id: bid, readonly: true, rows: "10" });
          t.value = d.body;
          return t;
        })()),
        el("div", { class: "actions" },
          el("button", { type: "button", class: "btn btn-gold btn-sm", text: "Copy email", on: { click: async () => toast((await copyText(d.body)) ? "Email copied. Paste it into your mail app, check it, then send." : "Couldn't copy. Select the text and copy it manually.") } }),
          el("button", { type: "button", class: "btn btn-ghost btn-sm", text: "Copy subject", on: { click: async () => toast((await copyText(d.subject)) ? "Subject copied." : "Couldn't copy.") } }),
          // Opens the caller's own mail app with a new draft. Nothing is sent from here.
          el("a", { class: "btn btn-ghost btn-sm", href: `mailto:?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`, text: "Open as a draft in my mail app" }),
        ),
      ));
    });
  } catch (err) {
    clear(box);
    box.append(el("p", { class: "banner banner-err", text: err.message }));
  }
}

export function initEmailDialog() {
  const dialog = $("#email-dialog");
  $("#email-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
}
