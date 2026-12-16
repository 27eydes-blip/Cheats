import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The sim must stay deterministic and DOM-free (docs/DESIGN.md §3). */
describe("sim purity", () => {
  const dir = join(__dirname, "../src/sim");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "worker.ts");
  for (const f of files) {
    it(`${f} uses no Math.random / DOM globals`, () => {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/Math\.random/);
      expect(src).not.toMatch(/\b(document|window|localStorage)\./);
    });
  }
});
