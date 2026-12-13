/** JSON-lines server log. Never pass emails, API keys, wallet addresses or tokens. */
export function log(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, svc: "web", ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}
