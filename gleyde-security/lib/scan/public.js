/* What a free-check visitor is allowed to see. The scanner still produces full advice
   (fix steps, copy-paste snippets, effort and "who does it") for Gleyde's own use, but the
   public report shows only WHAT is wrong and why it matters, never how to fix it.
   Applied on the server, so the instructions never reach the browser or the emailed copy. */

const HIDDEN = ["fix", "snippets", "effort", "who"];

const strip = (obj) => {
  const out = { ...obj };
  for (const k of HIDDEN) delete out[k];
  return out;
};

export const publicSection = (section) => ({ ...section, checks: (section.checks || []).map(strip) });

export function publicReport(report) {
  return {
    ...report,
    sections: (report.sections || []).map(publicSection),
    priorities: (report.priorities || []).map(strip),
  };
}
