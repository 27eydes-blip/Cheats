/* Pre-call prep: the lead's local time, the do-not-call status and three talking points.
   The free check only runs after the caller ticks "The owner said yes" (the server refuses
   without it too). Nothing here dials or sends anything. */
import { api } from "./api.js";
import { $, clear, copyText, el, setStatus, toast } from "./dom.js";
import { COMPLIANCE_REMINDER, INDUSTRY_SCRIPTS } from "./script-data.js";
import { markStale, state } from "./state.js";

let current = null; // the last prep response, for the script panel
let seq = 0;

export const prepFor = () => current;

/* The industry script for the active lead ("other" when unknown). */
export function industryScript() {
  const key = current?.industry || state.activeLead?.industry;
  return INDUSTRY_SCRIPTS[key && Object.hasOwn(INDUSTRY_SCRIPTS, key) ? key : "other"];
}

function render(p) {
  const time = $("#prep-time");
  time.className = `banner ${p.callTime.level === "ok" ? "banner-ok" : "banner-warn"}`;
  time.textContent = p.callTime.message;
  $("#prep-dnc").hidden = !p.doNotCall;
  const list = clear($("#prep-points"));
  for (const pt of p.talkingPoints.points) {
    list.append(el("li", {},
      pt.title ? el("span", { class: "pt-title", text: pt.title }) : null,
      el("span", { text: pt.say }),
      pt.leadsTo ? el("span", { text: ` ${pt.leadsTo}` }) : null));
  }
  $("#prep-source").textContent = p.talkingPoints.source === "check"
    ? `From the owner-approved check of ${p.check.domain} (grade ${p.check.grade}). Read them as written; don't make them sound worse.`
    : `From the ${INDUSTRY_SCRIPTS[p.industry].label.toLowerCase()} script. After a check, these switch to its real findings.`;
  const box = $("#prep-check");
  box.hidden = !p.canCheck;
  if (p.canCheck) {
    $("#prep-domain").textContent = p.lead.website;
    $("#prep-consent").checked = false;
    setStatus($("#prep-status"), "");
  }
}

export async function loadPrep() {
  const lead = state.activeLead;
  const card = $("#prep");
  const mine = ++seq;
  if (!lead) {
    current = null;
    card.hidden = true;
    window.dispatchEvent(new CustomEvent("prepchange"));
    return;
  }
  try {
    const p = await api.get(`prep?lead=${encodeURIComponent(lead.id)}`);
    if (mine !== seq) return; // a newer lead was picked meanwhile
    current = p;
    render(p);
    card.hidden = false;
  } catch (err) {
    if (mine !== seq) return;
    current = null;
    card.hidden = false;
    clear($("#prep-points"));
    const time = $("#prep-time");
    time.className = "banner banner-err";
    time.textContent = err.message;
    $("#prep-check").hidden = true;
  }
  window.dispatchEvent(new CustomEvent("prepchange"));
}

async function runCheck() {
  const status = $("#prep-status");
  if (!current) return;
  if (!$("#prep-consent").checked) {
    setStatus(status, "Only run it after the owner says yes. Then tick the box.", "err");
    $("#prep-consent").focus();
    return;
  }
  const btn = $("#prep-run");
  btn.disabled = true;
  setStatus(status, "Checking public settings…");
  try {
    const body = { domain: current.lead.website, consent: true, lead_id: current.lead.id };
    if (current.lead.industry) body.industry = current.lead.industry;
    const r = await api.post("check", body);
    state.lastCheck = r.result;
    markStale("today", "stats", "log");
    toast(`Grade ${r.result.grade}. The talking points now use the real findings.`);
    await loadPrep();
    setStatus($("#prep-status"), `Done: grade ${r.result.grade}.`, "ok");
  } catch (err) {
    setStatus(status, err.message, "err");
  } finally {
    btn.disabled = false;
  }
}

export function initPrep() {
  $("#call-reminder").textContent = COMPLIANCE_REMINDER;
  $("#prep-run").addEventListener("click", runCheck);
  const booking = $("#call-lead-booking");
  booking.hidden = !state.me.user.booking_url;
  booking.addEventListener("click", async () => {
    toast((await copyText(state.me.user.booking_url)) ? "Booking link copied. Read it out or paste it into your email." : "Couldn't copy. Find it on your profile.");
  });
  window.addEventListener("activelead", loadPrep);
}
