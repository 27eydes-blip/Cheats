/* The client and audit pipeline, in order. The server and the database both refuse any stage
   marked needsAuth until a signed authorization (the agreement plus Exhibit A) is recorded. */
export const STAGES = [
  { id: "lead", label: "Lead", needsAuth: false, help: "Someone we could help. Only passive, public checks so far." },
  { id: "booked", label: "Booked", needsAuth: false, help: "A call or audit is booked. Send the agreement and Exhibit A." },
  { id: "authorized", label: "Authorized", needsAuth: true, help: "The client signed the agreement and Exhibit A. Recorded by an admin." },
  { id: "testing", label: "Active testing", needsAuth: true, help: "Active testing, only inside the signed scope and window." },
  { id: "report", label: "Report", needsAuth: true, help: "Findings report written and delivered." },
  { id: "fixes", label: "Fixes", needsAuth: true, help: "Approved fixes applied, then one re-check." },
  { id: "paid", label: "Paid", needsAuth: true, help: "Invoice paid. Engagement closed." },
  { id: "lost", label: "Lost", needsAuth: false, help: "Not going ahead. Keep notes short." },
];
export const STAGE_IDS = STAGES.map((s) => s.id);
export const AUTH_STAGES = STAGES.filter((s) => s.needsAuth).map((s) => s.id);
export const TASK_STATUSES = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "blocked", label: "Blocked" },
  { id: "done", label: "Done" },
];
