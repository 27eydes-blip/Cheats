/* The people of Gleyde Technologies. Names and roles only: no email address is ever written
   here. Who can sign in is decided by the Cloudflare Access policy and the settings
   CALLER_ADMIN_EMAILS (admins) and COMMAND_TEAM_EMAILS (optional second lock). */
export const PEOPLE = [
  {
    id: "sammy", name: "Sammy Eyde", initials: "SE", role: "Founder & CEO", access: "admin",
    note: "The public About page names him \"Sam Eyde III\". Needs confirming which name to show.",
  },
  {
    id: "tristan", name: "Tristan Kerr", initials: "TK", role: "Chief Technology Officer (needs confirming)", access: "admin",
    note: "The About page says Chief Technology Officer; an older commit says CFO. Needs confirming.",
  },
  {
    id: "pierce", name: "Pierce Habayeb", initials: "PH", role: "Team member", access: "team",
    note: "Spelling of the last name needs confirming.",
  },
  { id: "mateo", name: "Mateo Juncaj", initials: "MJ", role: "Team member", access: "team", note: "" },
  {
    id: "juwon", name: "Juwon Shon", initials: "JS", role: "COO (confirm role)", access: "none",
    note: "Part of the company. No Command Center access unless Sammy says so.",
  },
  {
    id: "abe", name: "Abe Cuddyback", initials: "AC", role: "Audits and sales calls (confirm role)", access: "none",
    note: "Part of the company. No Command Center access unless Sammy says so.",
  },
];

/* People who can own a task or a client: the four with Command Center access. */
export const OWNERS = PEOPLE.filter((p) => p.access !== "none").map((p) => ({ id: p.id, name: p.name, initials: p.initials }));
export const OWNER_IDS = OWNERS.map((o) => o.id);
