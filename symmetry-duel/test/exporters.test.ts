import { describe, expect, it } from "vitest";
import { csvCell, rankingToCsv } from "../src/core/exporters";
import { anonLabel } from "../src/core/ranking";
import type { Analysis, Face } from "../src/core/types";

const analysis = (score: number | null, issues: Analysis["issues"] = []): Analysis => ({
  version: 1,
  score,
  features: [
    { key: "eyes", label: "Eyes", error: 0.01, score: 90 },
    { key: "jaw", label: "Jaw", error: 0.05, score: 66.66 },
  ],
  issues,
  pose: null,
  landmarks: null,
  imageWidth: 640,
  imageHeight: 640,
  analyzedAt: 0,
});

const face = (name: string, a: Analysis | null, override = false): Face => ({
  id: name,
  groupId: "g1",
  name,
  blob: new Blob(),
  width: 640,
  height: 640,
  createdAt: 0,
  elo: 1512.4,
  wins: 3,
  losses: 1,
  placed: true,
  analysis: a,
  overrideSoftIssues: override,
});

describe("CSV export", () => {
  it("escapes quotes, commas and new lines", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(null)).toBe("");
  });

  it("defuses spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
  });

  it("writes one row per face with measured and vote scores", () => {
    const csv = rankingToCsv(
      [
        { rank: 1, face: face("Ana", analysis(81.234)), vote: 7.25 },
        {
          rank: 2,
          face: face("Bo, Jr", analysis(70, [{ code: "tilted", severity: "hard", message: "Tilted." }])),
          vote: 2.75,
        },
        { rank: 3, face: face("Cy", null), vote: 5 },
      ],
      "Class 1",
    );
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("# Class 1");
    expect(lines[1].startsWith("rank,name,your_vote_0_10,measured_0_100")).toBe(true);
    expect(lines[2]).toBe("1,Ana,7.3,81.2,3,1,1512,90.0,,,,66.7,");
    // A photo that failed the quality check is not scored.
    expect(lines[3]).toBe('2,"Bo, Jr",2.8,,3,1,1512,,,,,,Tilted.');
    expect(lines[4]).toBe("3,Cy,5.0,,3,1,1512,,,,,,not measured");
  });
});

describe("class mode labels", () => {
  it("counts A..Z then AA, AB", () => {
    expect(anonLabel(0)).toBe("Face A");
    expect(anonLabel(25)).toBe("Face Z");
    expect(anonLabel(26)).toBe("Face AA");
    expect(anonLabel(27)).toBe("Face AB");
  });
});
