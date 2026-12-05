/* The building: floors in the sidebar, the tower diagram and the command palette. */
export const FLOORS = [
  { num: 1, id: "lobby", name: "Lobby", href: "#/lobby", blurb: "Company status at a glance" },
  { num: 2, id: "ops", name: "Operations", href: "#/ops", blurb: "Every system, how it works, how to fix it" },
  { num: 3, id: "signals", name: "What changed", href: "#/signals", blurb: "Commits, deploys and CI" },
  { num: 4, id: "deploy", name: "Deploy", href: "#/deploy", blurb: "What's live and the safe merge order" },
  { num: 5, id: "sales", name: "Sales floor", href: "#/sales", blurb: "Lead to paid, with the authorization gate" },
  { num: 6, id: "lab", name: "Security lab", href: "#/lab", blurb: "Scoring, email checks, audit method" },
  { num: 7, id: "vault", name: "Vault", href: "#/vault", blurb: "Agreement, Exhibit A, legal, insurance" },
  { num: 8, id: "library", name: "Library", href: "#/library", blurb: "Call script, training, pricing, brand" },
  { num: 9, id: "tasks", name: "Tasks", href: "#/tasks", blurb: "Who's doing what, by when" },
  { num: 10, id: "checklist", name: "Setup wizard", href: "#/checklist", blurb: "Setup steps left, in order" },
  { num: 11, id: "risks", name: "Risks & fixes", href: "#/risks", blurb: "Known problems and the fix" },
];

export const EXTRA = [
  { id: "people", name: "People", href: "#/people" },
  { id: "break-glass", name: "Break glass", href: "/command/break-glass" },
];

export const ADMIN_PAGES = [
  { id: "admin-preflight", name: "Preflight", href: "#/admin/preflight" },
  { id: "admin-secrets", name: "Secrets status", href: "#/admin/secrets" },
  { id: "admin-settings", name: "Settings", href: "#/admin/settings" },
  { id: "admin-log", name: "Admin log", href: "#/admin/log" },
  { id: "admin-leads", name: "Leads & calls", href: "#/admin/leads" },
];
