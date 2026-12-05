/* Floors 5, 9 and 10: the Sales floor pipeline, the Tasks board and the Launch checklist.
   The browser mirrors the rules, but the server (and the database) enforce them. */
import { get, post, ApiError } from "../api.js";
import { h, clear, pageHead, section, notice, toast, when } from "../dom.js";
import { OWNERS } from "../content/people.js";
import { STAGES, TASK_STATUSES } from "../content/pipeline.js";
import { CHECKLIST, VERIFIED as CHECK_VERIFIED } from "../content/checklist.js";
import { verifiedTag } from "./ops.js";

const ownerName = (id) => OWNERS.find((o) => o.id === id)?.name || "Unassigned";
const ownerInitials = (id) => OWNERS.find((o) => o.id === id)?.initials || "—";
const today = () => new Date().toISOString().slice(0, 10);
let uid = 0;

function field(label, control, hint) {
  const id = control.id || `f${++uid}`;
  control.id = id;
  const err = h("p", { class: "field-error", id: `${id}-err`, hidden: true });
  control.setAttribute("aria-describedby", `${id}-err`);
  return h("div", { class: "field", dataset: { field: control.name } }, h("label", { for: id }, label), control, hint ? h("p", { class: "small dim" }, hint) : null, err);
}
function ownerSelect(name = "owner", value = "", required = true) {
  return h("select", { name, required }, h("option", { value: "" }, required ? "Choose…" : "Unassigned"), OWNERS.map((o) => h("option", { value: o.id, selected: o.id === value }, o.name)));
}
function showErrors(form, err) {
  for (const p of form.querySelectorAll(".field-error")) p.hidden = true;
  for (const c of form.querySelectorAll("[aria-invalid]")) c.removeAttribute("aria-invalid");
  const errors = err?.data?.errors || {};
  for (const [k, msg] of Object.entries(errors)) {
    const f = form.querySelector(`[data-field="${k}"]`);
    if (!f) continue;
    const p = f.querySelector(".field-error");
    p.textContent = msg;
    p.hidden = false;
    f.querySelector("input,select,textarea")?.setAttribute("aria-invalid", "true");
  }
  form.querySelector(".form-msg").textContent = err ? err.message : "";
  form.querySelector("[aria-invalid]")?.focus();
}
const dbOff = () => notice("warn", "The Command Center database isn't connected yet.", "This floor needs it. Runbooks, systems and Break glass still work. Setup: docs/command/SETUP.md.");

/* ------------------------------------------------------------------- Tasks */
export async function tasks({ state }) {
  const wrap = h("div");
  const head = pageHead({ eyebrow: "Floor 09 · Tasks", title: "Tasks", lede: "Who's doing what, by when. Every change is logged under your own sign-in." });
  if (!state.db) return h("div", null, head, dbOff());
  let filter = "";
  const board = h("div", { class: "board", role: "region", "aria-label": "Task board", tabindex: "0" });
  async function load() {
    const { tasks: rows } = await get("tasks");
    clear(board);
    for (const st of TASK_STATUSES) {
      const items = rows.filter((t) => t.status === st.id && (!filter || t.owner === filter));
      board.append(h("section", { class: "col", "aria-labelledby": `col-${st.id}` },
        h("h2", { class: "col-head", id: `col-${st.id}` }, h("span", null, st.label), h("span", { class: "dim" }, String(items.length))),
        items.length ? h("ul", null, items.map((t) => taskItem(t))) : h("p", { class: "empty" }, "Nothing here.")));
    }
  }
  function taskItem(t) {
    const overdue = t.due_on && t.due_on < today() && t.status !== "done";
    const sel = h("select", { "aria-label": `Status of ${t.title}` }, TASK_STATUSES.map((s) => h("option", { value: s.id, selected: s.id === t.status }, s.label)));
    sel.addEventListener("change", async () => {
      try {
        await post(`tasks/${t.id}`, { status: sel.value });
        toast(`Moved to ${TASK_STATUSES.find((s) => s.id === sel.value).label}.`);
        await load();
      } catch (e) {
        toast(e.message);
      }
    });
    const del = h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": `Delete ${t.title}` }, "Delete");
    del.addEventListener("click", async () => {
      if (!confirm(`Delete "${t.title}"?`)) return;
      try {
        await post(`tasks/${t.id}/delete`, {});
        await load();
      } catch (e) {
        toast(e.message);
      }
    });
    return h("li", { class: "item", id: `task-${t.id}` },
      h("h3", null, t.title),
      h("div", { class: "item-meta" },
        h("span", { class: "avatar", "aria-hidden": "true" }, ownerInitials(t.owner)), h("span", null, ownerName(t.owner)),
        t.due_on ? h("span", { class: overdue ? "stale" : null }, overdue ? `Overdue · ${t.due_on}` : `Due ${t.due_on}`) : null),
      t.notes ? h("p", { class: "small muted" }, t.notes) : null,
      h("div", { class: "item-actions" }, sel, del));
  }
  const form = h("form", { class: "form card", novalidate: true },
    h("h2", { class: "card-label" }, "New task"),
    h("div", { class: "form-row" },
      field("Task", h("input", { name: "title", required: true, maxlength: "140", autocomplete: "off" })),
      field("Owner", ownerSelect()),
      field("Due date", h("input", { name: "due_on", type: "date" }))),
    field("Notes (optional)", h("textarea", { name: "notes", maxlength: "1000" }), "Never paste passwords or keys. They're removed automatically."),
    h("div", { class: "item-actions" }, h("button", { class: "btn btn-primary", type: "submit" }, "Add task"), h("p", { class: "form-msg", role: "status" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await post("tasks", { title: fd.get("title"), owner: fd.get("owner"), due_on: fd.get("due_on") || null, notes: fd.get("notes") || null });
      form.reset();
      showErrors(form, null);
      toast("Task added.");
      await load();
    } catch (err) {
      showErrors(form, err);
    }
  });
  const ownerFilter = ownerSelect("filter", "", false);
  ownerFilter.firstChild.textContent = "Everyone";
  ownerFilter.addEventListener("change", () => {
    filter = ownerFilter.value;
    load();
  });
  await load();
  wrap.append(head, h("div", { class: "section-head" }, h("div", { class: "field" }, h("label", { for: "task-filter" }, "Show"), Object.assign(ownerFilter, { id: "task-filter" }))), board, h("div", { class: "section" }, form));
  return wrap;
}

/* ------------------------------------------------------------------- Sales */
export async function sales({ state }) {
  const admin = state.me.role === "admin";
  const head = pageHead({ eyebrow: "Floor 05 · Sales floor", title: "Sales floor", lede: "Every client from lead to paid. Active testing stays locked until a signed authorization (the agreement plus Exhibit A) is recorded by an admin." });
  if (!state.db) return h("div", null, head, dbOff(), admin ? h("p", { class: "section" }, h("a", { href: "#/admin/leads" }, "Leads and calls from the caller dashboard →")) : null);
  const board = h("div", { class: "board", role: "region", "aria-label": "Client pipeline", tabindex: "0" });
  const authDialog = h("dialog", { class: "modal", "aria-labelledby": "auth-title" });
  async function load() {
    const { clients } = await get("clients");
    clear(board);
    for (const st of STAGES) {
      const items = clients.filter((c) => c.stage === st.id);
      board.append(h("section", { class: "col", "aria-labelledby": `stage-${st.id}` },
        h("h2", { class: "col-head", id: `stage-${st.id}` }, h("span", null, st.label), st.needsAuth ? h("span", { class: "lock" }, "🔒 signed auth") : h("span", { class: "dim" }, String(items.length))),
        h("p", { class: "small dim" }, st.help),
        items.length ? h("ul", null, items.map(clientItem)) : h("p", { class: "empty" }, "None.")));
    }
  }
  function clientItem(c) {
    const sel = h("select", { "aria-label": `Stage of ${c.business}` }, STAGES.map((s) => h("option", {
      value: s.id, selected: s.id === c.stage, disabled: s.needsAuth && !c.authorized,
    }, s.needsAuth && !c.authorized ? `${s.label} (needs signed authorization)` : s.label)));
    sel.addEventListener("change", async () => {
      try {
        await post(`clients/${c.id}`, { stage: sel.value });
        toast("Stage updated.");
        await load();
      } catch (e) {
        toast(e.message);
        sel.value = c.stage;
      }
    });
    return h("li", { class: "item", id: `client-${c.id}` },
      h("h3", null, c.business),
      h("div", { class: "item-meta" },
        c.website ? h("span", { class: "mono" }, c.website) : null,
        h("span", null, ownerName(c.owner)),
        c.follow_up_on ? h("span", { class: c.follow_up_on <= today() ? "stale" : null }, `Follow up ${c.follow_up_on}`) : null),
      h("p", { class: "item-meta" }, h("span", { class: `dot ${c.authorized ? "dot-ok" : "dot-off"}`, "aria-hidden": "true" }),
        h("span", null, c.authorized ? `Authorization signed ${c.auth_signed_on} by ${c.auth_signer}` : "No signed authorization")),
      c.notes ? h("p", { class: "small muted" }, c.notes) : null,
      h("div", { class: "item-actions" }, sel,
        admin && !c.authorized && c.stage !== "lost" ? h("button", { class: "btn btn-sm", type: "button", onClick: () => openAuth(c) }, "Record authorization") : null,
        admin ? h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": `Delete ${c.business}`, onClick: async () => {
          if (!confirm(`Delete ${c.business}? This can't be undone.`)) return;
          try {
            await post(`clients/${c.id}/delete`, {});
            await load();
          } catch (e) {
            toast(e.message);
          }
        } }, "Delete") : null));
  }
  function openAuth(c) {
    clear(authDialog);
    const form = h("form", { class: "form", novalidate: true },
      h("h2", { id: "auth-title" }, `Record signed authorization · ${c.business}`),
      h("p", { class: "small muted" }, "Only after you have the signed agreement AND Exhibit A in hand. Don't upload the file here; say where it's filed."),
      field("Date the client signed", h("input", { name: "signed_on", type: "date", required: true, max: today() })),
      field("Signed by (name)", h("input", { name: "signer", required: true, maxlength: "80", autocomplete: "off" })),
      field("Where the signed copy is filed", h("input", { name: "reference", required: true, maxlength: "200", autocomplete: "off" }), "For example: Shared drive / Clients / Smith Realty / signed.pdf"),
      h("div", { class: "field", dataset: { field: "confirm" } }, h("label", { class: "check" }, h("input", { type: "checkbox", name: "confirm" }), "I have the signed agreement and Exhibit A, and the signer can authorize testing of this site."), h("p", { class: "field-error", hidden: true })),
      h("p", { class: "form-msg", role: "status" }),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn btn-ghost", type: "button", onClick: () => authDialog.close() }, "Cancel"),
        h("button", { class: "btn btn-primary", type: "submit" }, "Record it")));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await post(`clients/${c.id}/authorization`, { signed_on: fd.get("signed_on"), signer: fd.get("signer"), reference: fd.get("reference"), confirm: fd.get("confirm") === "on" });
        authDialog.close();
        toast("Authorization recorded. Active testing is unlocked for this client.");
        await load();
      } catch (err) {
        showErrors(form, err);
      }
    });
    authDialog.append(form);
    authDialog.showModal();
    form.querySelector("input")?.focus();
  }
  const form = h("form", { class: "form card", novalidate: true },
    h("h2", { class: "card-label" }, "New lead or client"),
    h("div", { class: "form-row" },
      field("Business", h("input", { name: "business", required: true, maxlength: "120", autocomplete: "off" })),
      field("Contact name", h("input", { name: "contact_name", maxlength: "80", autocomplete: "off" })),
      field("Website", h("input", { name: "website", inputmode: "url", autocomplete: "off", placeholder: "example.com" }))),
    h("div", { class: "form-row" },
      field("Stage", h("select", { name: "stage" }, STAGES.filter((s) => !s.needsAuth).map((s) => h("option", { value: s.id }, s.label)))),
      field("Owner", ownerSelect("owner", "", false)),
      field("Follow up on", h("input", { name: "follow_up_on", type: "date" }))),
    field("Notes (optional)", h("textarea", { name: "notes", maxlength: "2000" })),
    h("div", { class: "item-actions" }, h("button", { class: "btn btn-primary", type: "submit" }, "Add"), h("p", { class: "form-msg", role: "status" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await post("clients", Object.fromEntries(["business", "contact_name", "website", "stage", "owner", "follow_up_on", "notes"].map((k) => [k, fd.get(k) || null])));
      form.reset();
      showErrors(form, null);
      toast("Added.");
      await load();
    } catch (err) {
      showErrors(form, err);
    }
  });
  await load();
  return h("div", null, head,
    notice("info", "Owner consent first.", "Passive checks only until the client signs. No scare tactics, no guarantees of security."),
    h("div", { class: "section" }, board),
    h("div", { class: "section" }, form),
    admin ? h("p", { class: "section" }, h("a", { href: "#/admin/leads" }, "Admin: leads and calls from the caller dashboard →")) : null,
    authDialog);
}

/* --------------------------------------------------------------- Checklist */
export async function checklist({ state }) {
  const admin = state.me.role === "admin";
  let saved = [];
  let err = null;
  if (state.db) {
    try {
      saved = (await get("checklist")).state;
    } catch (e) {
      err = e;
    }
  }
  const byId = Object.fromEntries(saved.map((s) => [s.item_id, s]));
  const done = CHECKLIST.filter((c) => byId[c.id]?.done).length;
  const meter = h("span");
  requestAnimationFrame(() => meter.style.setProperty("width", `${Math.round((done / CHECKLIST.length) * 100)}%`));
  const groups = [...new Set(CHECKLIST.map((c) => c.group))];
  return h("div", null,
    pageHead({ eyebrow: "Floor 10 · Launch checklist", title: "Launch checklist", lede: "The setup steps left before everything is live. Admins tick them off; each tick is logged under their name." }),
    h("p", null, verifiedTag(CHECK_VERIFIED)),
    !state.db ? dbOff() : null,
    err ? notice("warn", "Couldn't load ticks.", err.message) : null,
    !admin ? notice("info", "Read-only for team members.", "Ask Sammy or Tristan to tick a step when it's done.") : null,
    h("div", { class: "card section" }, h("p", { class: "card-label" }, `${done} of ${CHECKLIST.length} done`), h("div", { class: "meter", role: "img", "aria-label": `${done} of ${CHECKLIST.length} steps done` }, meter)),
    groups.map((g) => section(g, h("ul", { class: "list" }, CHECKLIST.filter((c) => c.group === g).map((c) => {
      const st = byId[c.id];
      const box = h("input", { type: "checkbox", id: `chk-${c.id}`, checked: Boolean(st?.done), disabled: !admin || !state.db });
      box.addEventListener("change", async () => {
        try {
          await post(`checklist/${c.id}`, { done: box.checked });
          toast(box.checked ? "Marked done." : "Marked not done.");
        } catch (e) {
          box.checked = !box.checked;
          toast(e instanceof ApiError ? e.message : "Couldn't save.");
        }
      });
      return h("li", { id: c.id },
        box,
        h("div", { class: "grow" },
          h("h3", null, h("label", { for: `chk-${c.id}` }, c.title)),
          h("p", null, c.why),
          h("ol", { class: "bullets small" }, c.steps.map((s) => h("li", null, s))),
          h("p", { class: "mono" }, st?.done ? `Done by ${st.done_by} · ${when(st.done_at)}` : `Known state: ${c.known}`)));
    })))));
}
