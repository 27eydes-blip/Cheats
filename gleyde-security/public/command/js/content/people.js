/* The people of Gleyde Technologies. Names and roles only: no email address is ever written
   here. Who can sign in is decided by the Cloudflare Access policy and the settings
   CALLER_ADMIN_EMAILS (admins) and COMMAND_TEAM_EMAILS (optional second lock). */
/* The team, as the owner (Sammy Eyde, Founder & CEO) set it on 2026-12-05. scripts/claims.mjs
   checks this list, the About page and the setup docs against it. */
export const PEOPLE = [
  {
    id: "sammy", name: "Sammy Eyde", initials: "SE", role: "Founder & CEO", access: "admin", caller: false,
    note: "The public About page names him \"Sam Eyde III\". Needs confirming which name to show.",
  },
  { id: "tristan", name: "Tristan Kerr", initials: "TK", role: "COO & CFO", access: "admin", caller: false, note: "" },
  {
    id: "pierce", name: "Pierce Habayeb", initials: "PH", role: "Caller", access: "team", caller: true,
    note: "Needs confirming: the spelling of the last name (Habayeb).",
  },
  { id: "mateo", name: "Mateo Juncaj", initials: "MJ", role: "Caller", access: "team", caller: true, note: "" },
];

/* People who can own a task or a client: everyone on the team (all four have Command Center access). */
export const OWNERS = PEOPLE.filter((p) => p.access !== "none").map((p) => ({ id: p.id, name: p.name, initials: p.initials }));
export const OWNER_IDS = OWNERS.map((o) => o.id);
