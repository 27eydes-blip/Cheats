/* Check box: runs the free Security Check only after "The owner said yes" is ticked.
   The server enforces the same rule and records who ticked it and when. */
import { api, ApiError } from "./api.js";
import { $, clear, el, fmtTime, setStatus, showFieldErrors } from "./dom.js";
import { prefillLog } from "./log.js";
import { sweepRing } from "./ring.js";
import { markStale, state } from "./state.js";

let last = null; // { result, domain, industry, leadId }

export function initCheck() {
  const f = $("#check-form");
  const consent = $("#ck-consent");
  const run = $("#ck-run");
  const industry = $("#ck-industry");
  for (const [v, label] of Object.entries(state.me.industries)) if (v !== "other") industry.append(el("option", { value: v, text: label }));

  consent.addEventListener("change", () => {
    run.disabled = !consent.checked;
    $("#ck-consent-err").textContent = "";
  });

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = $("#ck-status");
    if (!consent.checked) {
      showFieldErrors(f, "ck", { consent: "Tick the box only after the owner clearly says yes." });
      return;
    }
    const body = { domain: $("#ck-domain").value, industry: industry.value, consent: true };
    if ($("#ck-lead").value) body.lead_id = Number($("#ck-lead").value);
    showFieldErrors(f, "ck", {});
    run.disabled = true;
    setStatus(status, "Running the check. This takes about 10 to 20 seconds…");
    $("#ck-result").hidden = true;
    $("#ck-loading").hidden = false;
    try {
      const r = await api.post("check", body);
      last = { result: r.result, domain: r.result.domain, industry: industry.value, leadId: body.lead_id || null };
      state.lastCheck = r.result;
      markStale("today");
      render(r);
      setStatus(status, "");
    } catch (err) {
      if (err instanceof ApiError) showFieldErrors(f, "ck", err.body.fields || {});
      setStatus(status, err.message, "err");
      run.disabled = !consent.checked;
    } finally {
      $("#ck-loading").hidden = true;
      // Every check needs its own fresh yes.
      consent.checked = false;
      run.disabled = true;
    }
  });

  $("#ck-log").addEventListener("click", () => {
    if (!last) return;
    prefillLog({ id: last.leadId, website: last.domain, grade: last.result.grade, outcome: "check_run", industry: last.industry || undefined });
  });
  $("#ck-again").addEventListener("click", () => {
    f.reset();
    $("#ck-lead").value = "";
    $("#ck-result").hidden = true;
    run.disabled = true;
    $("#ck-domain").focus();
  });
}

function render({ result, consent, cached }) {
  const g = $("#ck-grade");
  g.textContent = result.grade;
  const low = result.grade === "D" || result.grade === "F";
  g.className = `grade ${low ? "low" : ""}`.trim();
  $(".grade-ring").classList.toggle("low", low);
  void g.offsetWidth; // restart the reveal animation for each new result
  g.classList.add("reveal");
  g.setAttribute("aria-label", `Grade ${result.grade}`);
  $("#ck-result-h").textContent = result.domain;
  $("#ck-score").textContent = `${result.score} out of 100. ${result.headline}`;
  $("#ck-consent-note").textContent = `Owner's yes recorded by ${consent.by} at ${fmtTime(consent.at)}.${cached ? " Result from a check in the last 15 minutes." : ""}`;
  const list = clear($("#ck-findings"));
  if (!result.findings.length) list.append(el("li", {}, el("p", { class: "say", text: "Nothing came up that needs attention first. That's good news to share." })));
  for (const f of result.findings) {
    list.append(el("li", {},
      el("h5", { text: f.title }),
      el("p", { class: "say", text: f.say }),
      el("p", { class: "lead-to" }, el("strong", { text: "What this can lead to: " }), f.leadsTo),
    ));
  }
  const note = $("#ck-industry-note");
  note.hidden = !result.industryNote;
  note.textContent = result.industryNote || "";
  $("#ck-disclaimer").textContent = result.disclaimer || "";
  const box = $("#ck-result");
  box.hidden = false;
  sweepRing($("#ck-grade-fill"), Math.max(0, Math.min(100, Number(result.score) || 0)) / 100); // the real score, out of 100
  box.focus();
}

/* Opens the check screen aimed at a lead's website. */
export function checkFor({ domain = "", industry = "", leadId = "" } = {}) {
  $("#ck-domain").value = domain || "";
  $("#ck-industry").value = industry && industry !== "other" ? industry : "";
  $("#ck-lead").value = leadId || "";
}
