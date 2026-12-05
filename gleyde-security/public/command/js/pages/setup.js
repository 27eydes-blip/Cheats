/* Floor 10: the Setup wizard (launch checklist) and the admin-only Preflight page.
   The wizard is the list in content/checklist.js, in one safe order. Admins tick steps (logged
   under their sign-in); team members read it. Preflight asks the server whether each setting,
   binding and migration is present: yes or no, never a value. */
import { get, post, ApiError } from "../api.js";
import { h, clear, pageHead, notice, toast, when, status } from "../dom.js";
import { CHECKLIST, PHASES, VERIFIED as CHECK_VERIFIED } from "../content/checklist.js";
import { verifiedTag } from "./ops.js";

const dbOff = () => notice("warn", "Ticks need the Command Center database.", "Until COMMAND_DB is bound, the steps show but can't be ticked. That binding is itself a step below.");

function meter(done, total, label) {
  const fill = h("span");
  requestAnimationFrame(() => fill.style.setProperty("width", `${total ? Math.round((done / total) * 100) : 0}%`));
  return h("div", { class: "meter", role: "img", "aria-label": label || `${done} of ${total} done` }, fill);
}

/* Preflight hints for a step: whether each thing it creates is present now. Admin only. */
function presence(c, pre) {
  if (!pre || !c.sets?.length) return null;
  const items = c.sets.map((name) => {
    if (name.startsWith("migrations:")) {
      const m = pre.migrations[name.split(":")[1]];
      const all = m.connected && m.applied && m.applied.length === m.expected.length;
      return h("li", null, status(all ? "ok" : m.connected ? "warn" : "off", `${name.split(":")[1]} migrations: ${!m.connected ? "database not bound here" : m.applied === null ? "can't tell" : `${m.applied.length} of ${m.expected.length} applied`}`));
    }
    const s = pre.settings.find((x) => x.name === name);
    return h("li", null, status(s?.set ? "ok" : s?.optional ? "off" : "bad", `${name}: ${s?.set ? "Yes" : "No"}`));
  });
  return h("div", { class: "presence" }, h("p", { class: "small dim" }, "Preflight, this deployment:"), h("ul", { class: "chips" }, items));
}

export async function wizard({ state, anchor }) {
  const admin = state.me.role === "admin";
  let saved = [];
  let err = null;
  let pre = null;
  const jobs = [];
  if (state.db) jobs.push(get("checklist").then((r) => { saved = r.state; }, (e) => { err = e; }));
  if (admin) jobs.push(get("admin/preflight").then((r) => { pre = r; }, () => { pre = null; }));
  await Promise.all(jobs);
  const byId = Object.fromEntries(saved.map((s) => [s.item_id, s]));
  const required = CHECKLIST.filter((c) => !c.optional);
  const doneCount = () => required.filter((c) => byId[c.id]?.done).length;
  const next = required.find((c) => !byId[c.id]?.done);

  const progress = h("div", { class: "card section wizard-progress" });
  function paintProgress() {
    const d = doneCount();
    const nxt = required.find((c) => !byId[c.id]?.done);
    clear(progress).append(
      h("p", { class: "card-label" }, `${d} of ${required.length} required steps done`),
      meter(d, required.length),
      h("p", { class: "small" }, nxt ? h("span", null, "Next: ", h("a", { href: `#/checklist#${nxt.id}` }, nxt.title)) : "Every required step is ticked. Run Preflight to confirm."),
      h("ol", { class: "phase-nav" }, PHASES.map((p) => {
        const steps = CHECKLIST.filter((c) => c.phase === p.id && !c.optional);
        const pd = steps.filter((c) => byId[c.id]?.done).length;
        return h("li", null, h("a", { href: `#/checklist#phase-${p.id}` }, p.title), h("span", { class: "dim mono small" }, ` ${pd}/${steps.length}`));
      })));
  }
  paintProgress();

  let n = 0;
  const phases = PHASES.map((p) => {
    const steps = CHECKLIST.filter((c) => c.phase === p.id);
    return h("section", { class: "section phase", "aria-labelledby": `phase-${p.id}` },
      h("h2", { id: `phase-${p.id}` }, p.title),
      h("p", { class: "muted" }, p.blurb),
      h("ol", { class: "wizard" }, steps.map((c) => {
        n += 1;
        const st = byId[c.id];
        const box = h("input", { type: "checkbox", id: `chk-${c.id}`, checked: Boolean(st?.done), disabled: !admin || !state.db });
        const stamp = h("p", { class: "mono small dim" }, st?.done ? `Done by ${st.done_by} · ${when(st.done_at)}` : `Known state (${CHECK_VERIFIED}): ${c.known}`);
        const li = h("li", { id: c.id, class: `step${st?.done ? " is-done" : ""}${c.id === next?.id ? " is-next" : ""}` },
          h("div", { class: "step-head" },
            h("span", { class: "step-num", "aria-hidden": "true" }, String(n)),
            h("h3", null, c.title, c.optional ? h("span", { class: "dim" }, " (optional)") : null)),
          h("p", null, c.why),
          h("div", { class: "step-cols" },
            h("div", null, h("p", { class: "card-label" }, "Do this"), h("ol", { class: "bullets small" }, c.do.map((s) => h("li", null, s)))),
            h("div", null, h("p", { class: "card-label" }, "How to verify"), h("ul", { class: "bullets small" }, c.verify.map((s) => h("li", null, s))))),
          presence(c, pre),
          h("div", { class: "step-done" }, box, h("label", { for: `chk-${c.id}` }, "Done"), admin ? null : h("span", { class: "small dim" }, " (admins tick)")),
          stamp);
        box.addEventListener("change", async () => {
          try {
            await post(`checklist/${c.id}`, { done: box.checked });
            byId[c.id] = { item_id: c.id, done: box.checked ? 1 : 0, done_by: state.me.name, done_at: Date.now() };
            li.classList.toggle("is-done", box.checked);
            stamp.textContent = box.checked ? `Done by you · just now` : `Known state (${CHECK_VERIFIED}): ${c.known}`;
            paintProgress();
            toast(box.checked ? `Step ${c.title.slice(0, 40)}… marked done.` : "Marked not done.");
          } catch (e) {
            box.checked = !box.checked;
            toast(e instanceof ApiError ? e.message : "Couldn't save.");
          }
        });
        return li;
      })));
  });

  return h("div", null,
    pageHead({ eyebrow: "Floor 10 · Setup wizard", title: "Setup wizard", lede: "Every step left before the private tools work, in one safe order. Each has the exact click path or command, a test that proves it worked, and a Done box. Names only: values go into Cloudflare, never here." }),
    h("p", null, verifiedTag(CHECK_VERIFIED), admin ? h("span", null, " · ", h("a", { href: "#/admin/preflight" }, "Open Preflight →")) : null),
    !state.db ? dbOff() : null,
    err ? notice("warn", "Couldn't load ticks.", err.message) : null,
    !admin ? notice("info", "Read-only for team members.", "Ask Sammy or Tristan to tick a step when it's done.") : null,
    progress,
    phases);
}

export async function preflight() {
  const d = await get("admin/preflight");
  const groups = [...new Set(d.settings.map((s) => s.system))];
  const yes = (b) => status(b ? "ok" : "bad", b ? "Yes" : "No");
  const mig = (key, label) => {
    const m = d.migrations[key];
    return h("tr", null, h("th", { scope: "row" }, label),
      h("td", null, m.connected ? status("ok", "Yes") : status("bad", "No")),
      h("td", { class: "mono small" }, m.expected.map((f) => h("span", { class: "mig" }, status(!m.connected || m.applied === null ? "off" : m.applied.includes(f) ? "ok" : "bad", f)))),
      h("td", { class: "small dim" }, m.method || "—"));
  };
  return h("div", null,
    pageHead({ eyebrow: "Admin · Preflight", title: "Preflight", lede: "Checks this deployment for everything the Setup wizard creates. Yes or no only: no value is read into this page, stored or logged." }),
    d.devOnlySet.length ? notice("bad", "A development-only setting is set.", `${d.devOnlySet.join(", ")} must never be set in production.`) : null,
    d.missing.length
      ? h("section", { class: "section", "aria-labelledby": "pf-missing" },
        h("h2", { id: "pf-missing" }, `Still missing (${d.missing.length})`),
        h("ul", { class: "list" }, d.missing.map((m) => h("li", null, h("span", { class: `dot dot-${m.kind === "danger" ? "bad" : "warn"}`, "aria-hidden": "true" }),
          h("div", { class: "grow" }, h("p", { class: "strong-line" }, m.what), m.step ? h("a", { class: "small", href: `#/checklist#${m.step}` }, "Setup step →") : null)))))
      : notice("ok", "Preflight passes.", "Every required setting, binding and migration is present here."),
    h("section", { class: "section", "aria-labelledby": "pf-access" },
      h("h2", { id: "pf-access" }, "Sign-in"),
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Check"), h("th", { scope: "col" }, "Result"))),
        h("tbody", null,
          h("tr", null, h("th", { scope: "row" }, "Team domain set"), h("td", null, yes(d.access.teamDomain))),
          h("tr", null, h("th", { scope: "row" }, "Both audience tags set"), h("td", null, yes(d.access.audSet))),
          h("tr", null, h("th", { scope: "row" }, "Command Center audience differs from the caller app's"), h("td", null, yes(d.access.audDiffers))),
          h("tr", null, h("th", { scope: "row" }, "Admins listed"), h("td", null, status(d.access.admins ? "ok" : "bad", String(d.access.admins)))),
          h("tr", null, h("th", { scope: "row" }, "Team members listed (second lock)"), h("td", null, status(d.access.teamListed ? "ok" : "warn", String(d.access.teamListed)))))))),
    h("section", { class: "section", "aria-labelledby": "pf-db" },
      h("h2", { id: "pf-db" }, "Databases and migrations"),
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Database"), h("th", { scope: "col" }, "Bound"), h("th", { scope: "col" }, "Migrations"), h("th", { scope: "col" }, "Read from"))),
        h("tbody", null, mig("caller", "gleyde-caller (CALLER_DB)"), mig("command", "gleyde-command (COMMAND_DB)"))))),
    groups.map((g) => {
      const id = `pf-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      return h("section", { class: "section", "aria-labelledby": id }, h("h2", { id }, g),
        h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, h("th", { scope: "col" }, "Name"), h("th", { scope: "col" }, "Type"), h("th", { scope: "col" }, "Present?"))),
          h("tbody", null, d.settings.filter((s) => s.system === g).map((s) => h("tr", null,
            h("th", { scope: "row", class: "mono" }, s.name, s.optional ? h("span", { class: "dim" }, " (optional)") : null),
            h("td", { class: "mono dim" }, s.kind),
            h("td", null, status(s.set ? "ok" : s.optional ? "off" : "bad", s.set ? "Yes" : "No"))))))));
    }),
    h("p", { class: "small dim section" }, `Checked ${when(d.checkedAt)}. Settings apply to new deployments only: after changing one, redeploy and check again.`));
}
