/* Plain-text version of a report, for email. Plain text only: nothing in a report
   (some of which comes from the scanned site) can render as HTML in the reader's inbox. */
const LABEL = { pass: "PASS", warn: "NEEDS WORK", fail: "AT RISK", info: "INFO", skip: "NOT CHECKED" };

export function formatReportText(report, { siteOrigin }) {
  const L = [];
  const rule = "-".repeat(60);
  L.push(`Website Security Check: ${report.domain}`);
  L.push(`Grade ${report.grade} (${report.score}/100) - ${report.headline}`);
  L.push(`Checked ${report.scannedAt.replace("T", " ").slice(0, 16)} UTC${report.platform?.label ? ` - Detected: ${report.platform.label}` : ""}`);
  L.push("");
  if (report.priorities?.length) {
    L.push("YOUR BIGGEST RISKS");
    L.push(rule);
    report.priorities.forEach((p, i) => {
      L.push(`${i + 1}. ${p.title}  [${p.impact} impact]`);
      L.push(`   ${p.why}`);
    });
    L.push("");
  }
  if (report.industry?.note) {
    L.push(`FOR ${report.industry.label.toUpperCase()} BUSINESSES`);
    L.push(rule);
    L.push(report.industry.note);
    L.push("");
  }
  for (const s of report.sections) {
    L.push(s.title.toUpperCase());
    L.push(rule);
    for (const c of s.checks) {
      L.push(`[${LABEL[c.status] || c.status}] ${c.title}`);
      L.push(`   ${c.detail}`);
    }
    L.push("");
  }
  L.push("GET THESE FIXED");
  L.push(rule);
  L.push("These risks stay open until someone closes them. Full Audit & Fix: $1,000 flat. Our team finds and fixes every issue, then re-tests to prove it's closed, with your written permission.");
  L.push(`Book a full security audit: ${siteOrigin}/contact?website=${encodeURIComponent(report.domain)}&score=${report.score}`);
  L.push(`Run the check again any time: ${siteOrigin}/security-check`);
  L.push("");
  L.push(report.disclaimer);
  return L.join("\n");
}
