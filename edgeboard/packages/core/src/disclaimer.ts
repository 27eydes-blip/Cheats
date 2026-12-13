/** One wording everywhere: footer, alerts, Terms, API responses. */
export const DISCLAIMER_SHORT =
  "Information only, not financial advice. EdgeBoard never trades for you. Signals show where a market price differs from our estimate and why; they are often wrong. See our public track record.";

export const DISCLAIMER_LONG = `${DISCLAIMER_SHORT} Prediction markets carry risk of total loss, may be restricted where you live, and displayed prices may not be executable. Nothing here is a recommendation to buy or sell anything, and nothing here is tailored to your situation.`;

/**
 * Phrases a signal rationale must never contain. Enforced by `assertNeutralWording`
 * and by tests on every detector's output.
 */
export const BANNED_PHRASES = [
  /\byou should\b/i,
  /\b(buy|sell) now\b/i,
  /\bguaranteed\b/i,
  /\brisk[- ]free\b/i,
  /\bfree money\b/i,
  /\binsider/i,
  /\bwe recommend\b/i,
  /\bsure thing\b/i,
];

export function findBannedPhrase(text: string): string | null {
  for (const re of BANNED_PHRASES) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

export function assertNeutralWording(text: string): void {
  const hit = findBannedPhrase(text);
  if (hit) throw new Error(`Rationale contains banned phrase "${hit}"`);
}
