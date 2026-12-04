/* The welcome screen after sign-in: who you are, your rank this week, today's goal,
   follow-ups due and one big "Start calling". */
import { api } from "./api.js";
import { levelLine, setAvatar } from "./art.js";
import { $, fmtDay, fmtWhen } from "./dom.js";

const fmtHm = (s) => {
  const [h, m] = s.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export async function loadWelcome() {
  try {
    const r = await api.get("home");
    setAvatar($("#wl-avatar"), r.initials);
    $("#wl-date").textContent = `${greeting()} · ${fmtDay(r.today)}`;
    $("#wl-name").textContent = `, ${r.name}`;
    levelLine($("#wl-level"), r.level, { bar: true });
    $("#wl-rank").textContent = r.rank ? `#${r.rank.rank}` : "–";
    $("#wl-rank").title = r.rank ? `${r.rank.rank} of ${r.rank.of} this week` : "";
    $("#wl-goal").textContent = `${r.conversationsToday}/${r.goal}`;
    $("#wl-due").textContent = String(r.followupsDue);
    $("#wl-start").textContent = r.followupsDue ? `Start calling · ${r.followupsDue} due` : "Start calling";
    const hours = $("#wl-hours");
    if (r.hours) {
      hours.textContent = `Your hours: ${fmtHm(r.hours.start)} to ${fmtHm(r.hours.end)}${r.hours.now === false ? " · outside your hours right now" : ""}`;
      hours.hidden = false;
    } else hours.hidden = true;
    $("#wl-recap").hidden = !r.recapReady;
    $("#wl-session").textContent = `Signed in ${fmtWhen(r.session.signin_at).replace(/^T/, "t").replace(/^Y/, "y")}. Previous sign-in: ${r.session.prev_signin_at ? fmtWhen(r.session.prev_signin_at) : "none recorded"}.`;
  } catch (err) {
    $("#wl-session").textContent = err.message;
  }
}
