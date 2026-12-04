/* Team feed: audits booked and shout-outs, first names only. A caller sees business names
   only for their own wins (the server enforces this). */
import { api, ApiError } from "./api.js";
import { $, ago, el, setStatus, showFieldErrors, toast } from "./dom.js";
import { renderList } from "./leads-ui.js";
import { state } from "./state.js";

const DAY = 24 * 60 * 60 * 1000;
let peopleLoaded = false;

async function loadPeople() {
  if (peopleLoaded) return;
  try {
    const r = await api.get("team");
    const sel = $("#sh-to");
    for (const p of r.people) if (p.id !== state.me.user.id) sel.append(el("option", { value: String(p.id), text: p.name }));
    peopleLoaded = true;
  } catch {
    /* the shout-out can still go to the whole team */
  }
}

function item(it) {
  const fresh = Date.now() - it.at < DAY;
  if (it.kind === "win") {
    return el("li", { class: ["win", it.you ? "mine" : "", fresh ? "fresh" : ""].filter(Boolean).join(" ") },
      el("span", { class: "feed-ico win-ico", "aria-hidden": "true" }),
      el("div", {},
        el("p", {}, el("strong", { text: it.you ? "You" : it.from }), ` booked an audit${it.business ? ` with ${it.business}` : ""}${it.industry ? ` · ${it.industry}` : ""}`),
        el("p", { class: "muted small", text: ago(it.at) })));
  }
  const remove = it.canRemove
    ? el("button", {
      type: "button", class: "btn btn-sm btn-ghost", text: "Remove", "aria-label": `Remove shout-out from ${it.you ? "you" : it.from}`,
      on: {
        click: async () => {
          if (!confirm("Remove this shout-out?")) return;
          try {
            await api.post(`shoutouts/${it.id}/remove`, {});
            loadTeam();
          } catch (err) {
            toast(err.message);
          }
        },
      },
    })
    : null;
  return el("li", { class: ["win", "shout", it.toYou ? "mine" : "", fresh ? "fresh" : ""].filter(Boolean).join(" ") },
    el("span", { class: "feed-ico shout-ico", "aria-hidden": "true" }),
    el("div", {},
      el("p", {}, el("strong", { text: it.you ? "You" : it.from }), " to ", el("strong", { text: it.to ? (it.toYou ? "you" : it.to) : "the team" }), ":"),
      el("p", { class: "shout-msg", text: it.message }),
      el("p", { class: "muted small", text: ago(it.at) })),
    remove);
}

export async function loadTeam() {
  loadPeople();
  const ul = $("#wins-list");
  try {
    const r = await api.get("feed");
    renderList(ul, r.items.map(item), "No wins or shout-outs yet. Be the first.");
  } catch (err) {
    renderList(ul, [el("li", { class: "banner banner-err", text: err.message })], "");
  }
}

export function initTeam() {
  const f = $("#shout-form");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = $("#sh-status");
    const message = f.elements.message.value.trim();
    if (!message) {
      showFieldErrors(f, "sh", { message: "Write a short message." });
      return;
    }
    const to = f.elements.to_id.value;
    try {
      const r = await api.post("shoutouts", { message, ...(to ? { to_id: Number(to) } : {}) });
      f.reset();
      showFieldErrors(f, "sh", {});
      setStatus(status, r.redacted ? "Posted. We removed something that looked private." : "Posted.", "ok");
      loadTeam();
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "sh", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });
}
