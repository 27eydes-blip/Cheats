/* Route table: hash path -> page. `admin: true` pages render "Admins only" for team members
   (and the server refuses their data with 403 regardless). */
import { h, pageHead } from "../dom.js";
import * as lobby from "./lobby.js";
import * as ops from "./ops.js";
import * as info from "./info.js";
import * as work from "./work.js";
import * as admin from "./admin.js";
import * as setup from "./setup.js";

const notFound = () => h("div", null, pageHead({ eyebrow: "404", title: "No such room.", lede: "Use the floors on the left, or press Ctrl K to search." }));

export const PAGES = {
  lobby: { title: "Lobby", render: lobby.render },
  ops: { title: "Operations", render: ({ seg }) => (seg[1] ? ops.detail(seg[1]) || notFound() : ops.list()) },
  runbook: { title: "Runbook", render: ({ seg }) => ops.runbook(seg[1]) || notFound() },
  signals: { title: "What changed", render: info.signals },
  deploy: { title: "Deploy", render: info.deploy },
  sales: { title: "Sales floor", render: work.sales },
  lab: { title: "Security lab", render: info.lab },
  vault: { title: "Vault", render: info.vault },
  library: { title: "Library", render: info.library },
  tasks: { title: "Tasks", render: work.tasks },
  checklist: { title: "Setup wizard", render: setup.wizard },
  risks: { title: "Risks & fixes", render: info.risks },
  people: { title: "People", render: info.people },
  "admin/secrets": { title: "Secrets status", admin: true, render: admin.secrets },
  "admin/settings": { title: "Settings", admin: true, render: admin.settings },
  "admin/preflight": { title: "Preflight", admin: true, render: setup.preflight },
  "admin/log": { title: "Admin log", admin: true, render: admin.log },
  "admin/leads": { title: "Leads & calls", admin: true, render: admin.leads },
  notfound: { title: "Not found", render: notFound },
  adminonly: { title: "Admins only", render: () => h("div", null, pageHead({ eyebrow: "Admin", title: "Admins only.", lede: "This page is for Command Center admins. If you need something from it, ask Sammy or Tristan." })) },
  error: { title: "Error", render: (err) => h("div", null, pageHead({ eyebrow: "Something went wrong", title: "This floor didn't load.", lede: err?.message || "Please try again." }), h("p", null, h("a", { href: "/command/break-glass" }, "Break glass →"))) },
};
