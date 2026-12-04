/* Phone numbers: US and Canada (North American Numbering Plan) only.
   Everything is stored as +1XXXXXXXXXX so "(517) 555-0142", "517.555.0142" and
   "+1 517 555 0142" are the same number for dedupe and the do-not-call list. */

/* Returns { phone: "+15175550142", display: "(517) 555-0142" } or { error }. */
export function normalizePhone(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return { error: "Please enter a phone number." };
  if (raw.length > 40) return { error: "That phone number is too long." };
  // Drop an extension ("x12", "ext. 12"): we only dial and dedupe on the main line.
  const main = raw.replace(/\s*(?:x|ext\.?|extension)\s*\d{1,6}\s*$/i, "");
  if (!/^\+?[\d\s().-]+$/.test(main)) return { error: "Phone numbers can only contain digits, spaces, ( ) - . and a leading +." };
  let digits = main.replace(/\D/g, "");
  if (main.startsWith("+") && !digits.startsWith("1")) return { error: "Only US and Canadian numbers (+1) are supported." };
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return { error: "Please enter a 10-digit US or Canadian number." };
  // NANP: area code and exchange both start with 2-9.
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return { error: "That isn't a valid US or Canadian number." };
  return { phone: `+1${digits}`, display: formatPhone(`+1${digits}`) };
}

export function formatPhone(e164) {
  const d = String(e164 || "").replace(/^\+1/, "");
  return /^\d{10}$/.test(d) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(e164 || "");
}
