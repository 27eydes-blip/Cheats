/* Profile: display name, goal (within the admin's limits), working hours, a short bio and
   an optional booking link.
   Identity itself (email, sign-in) comes from Cloudflare Access and can't be changed here. */
import { api, ApiError } from "./api.js";
import { levelLine, setAvatar } from "./art.js";
import { $, fmtWhen, setStatus, showFieldErrors, toast } from "./dom.js";
import { markStale, state } from "./state.js";

let onSaved = () => {};

function fill(r) {
  const p = r.profile;
  setAvatar($("#pf-avatar"), p.initials);
  $("#pf-name").textContent = p.name;
  $("#pf-email").textContent = p.email;
  $("#pf-email2").textContent = p.email;
  levelLine($("#pf-level"), r.level, { bar: true });
  const f = $("#profile-form");
  f.elements.display_name.value = p.display_name || "";
  f.elements.bio.value = p.bio || "";
  f.elements.work_start.value = p.work_start || "";
  f.elements.work_end.value = p.work_end || "";
  f.elements.booking_url.value = p.booking_url || "";
  const goal = $("#pf-goal");
  goal.min = String(r.goal.min);
  goal.max = String(r.goal.max);
  goal.value = r.goal.personal ? String(r.goal.personal) : "";
  goal.placeholder = String(r.goal.team);
  $("#pf-goal-help").textContent = `Conversations a day, between ${r.goal.min} and ${r.goal.max}. Leave empty to use the team goal (${r.goal.team}).`;
  $("#pf-signin").textContent = fmtWhen(r.session.signin_at);
  $("#pf-prev").textContent = r.session.prev_signin_at ? fmtWhen(r.session.prev_signin_at) : "None recorded";
}

export async function loadProfile() {
  try {
    fill(await api.get("profile"));
  } catch (err) {
    setStatus($("#pf-status"), err.message, "err");
  }
}

export function initProfile(savedCb) {
  onSaved = savedCb || onSaved;
  const f = $("#profile-form");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = $("#pf-status");
    const v = (n) => f.elements[n].value.trim();
    const body = {
      display_name: v("display_name") || null,
      bio: v("bio") || null,
      daily_goal: v("daily_goal") ? Number(v("daily_goal")) : null,
      work_start: v("work_start") || null,
      work_end: v("work_end") || null,
      booking_url: v("booking_url") || null,
    };
    setStatus(status, "Saving…");
    try {
      const r = await api.post("profile", body);
      showFieldErrors(f, "pf", {});
      fill(r);
      state.me.user = { ...state.me.user, ...r.profile, first_name: r.profile.name };
      $("#call-lead-booking").hidden = !state.me.user.booking_url;
      state.me.dailyGoal = r.goal.current;
      markStale("today", "welcome", "stats");
      onSaved();
      setStatus(status, r.redacted ? "Saved. We removed something from your bio that looked private." : "Saved.", "ok");
      toast("Profile saved.");
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "pf", err.body.fields || {});
      setStatus(status, err.message, "err");
    }
  });
}
