import { describe, expect, it } from "vitest";
import { ELO_K } from "../src/core/ranking";
import {
  buildVotes,
  cleanText,
  mergeVotes,
  PACK_TYPE,
  parseShareFile,
  type Ratable,
  ShareError,
  slug,
  VOTES_TYPE,
  type VotesFile,
} from "../src/core/share";
import type { DuelRecord } from "../src/core/types";

const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";

const pack = (over: Record<string, unknown> = {}) => ({
  type: PACK_TYPE,
  version: 1,
  groupId: "g-1",
  groupName: "Biology 2B",
  classMode: true,
  from: "Sam",
  createdAt: 1,
  faces: [
    { id: "f1", name: "Ana", image: IMG },
    { id: "f2", name: "Bo", image: IMG },
  ],
  ...over,
});

const votes = (duels: VotesFile["duels"], over: Partial<VotesFile> = {}): VotesFile => ({
  type: VOTES_TYPE,
  version: 1,
  groupId: "g-1",
  voterId: "dev-2",
  voterName: "Alex",
  createdAt: 1,
  duels,
  ...over,
});

const expectShareError = (text: string, message?: RegExp) => {
  expect(() => parseShareFile(text)).toThrow(ShareError);
  if (message) expect(() => parseShareFile(text)).toThrow(message);
};

describe("duel pack files", () => {
  it("reads a valid pack", () => {
    const r = parseShareFile(JSON.stringify(pack()));
    expect(r.kind).toBe("pack");
    if (r.kind !== "pack") return;
    expect(r.pack.groupName).toBe("Biology 2B");
    expect(r.pack.classMode).toBe(true);
    expect(r.pack.faces.map((f) => f.name)).toEqual(["Ana", "Bo"]);
  });

  it("rejects files that are not Symmetry Duel files", () => {
    expectShareError("not json", /isn't a Symmetry Duel file/);
    expectShareError(JSON.stringify({ type: "other" }), /isn't a Symmetry Duel file/);
    expectShareError("[1,2]");
  });

  it("rejects packs from a newer app version", () => {
    expectShareError(JSON.stringify(pack({ version: 99 })), /newer version/);
  });

  it("rejects bad images, ids and duplicate photos", () => {
    expectShareError(JSON.stringify(pack({ faces: [{ id: "f1", name: "x", image: "javascript:alert(1)" }] })));
    expectShareError(JSON.stringify(pack({ faces: [{ id: "f1", name: "x", image: "data:image/svg+xml;base64,PHN2Zz4=" }] })));
    expectShareError(JSON.stringify(pack({ faces: [{ id: "../x", name: "x", image: IMG }] })));
    expectShareError(JSON.stringify(pack({ faces: [{ id: "f1", name: "a", image: IMG }, { id: "f1", name: "b", image: IMG }] })));
    expectShareError(JSON.stringify(pack({ faces: [] })), /no photos/);
    expectShareError(JSON.stringify(pack({ groupId: "a b" })));
  });

  it("cleans names and fills in missing ones", () => {
    const r = parseShareFile(
      JSON.stringify(pack({ groupName: "  ", faces: [{ id: "f1", name: "A‮nA\n\tx".padEnd(80, "z"), image: IMG }, { id: "f2", image: IMG }] })),
    );
    if (r.kind !== "pack") throw new Error();
    expect(r.pack.groupName).toBe("Shared group");
    expect(r.pack.faces[0].name).not.toMatch(/[\n\t‮]/);
    expect(r.pack.faces[0].name.length).toBeLessThanOrEqual(40);
    expect(r.pack.faces[1].name).toBe("Face 2");
  });
});

describe("votes files", () => {
  const records: DuelRecord[] = [
    { id: "d1", groupId: "g-1", a: "f1", b: "f2", result: "a", at: 10, voterId: null },
    { id: "d2", groupId: "g-1", a: "f2", b: "f1", result: "tie", at: 20, voterId: null },
    { id: "d3", groupId: "g-other", a: "x1", b: "x2", result: "a", at: 30, voterId: null },
    { id: "d4", groupId: "g-1", a: "f1", b: "f2", result: "b", at: 40, voterId: "someone-else" },
  ];

  it("exports only your own votes in that group, and reads them back", () => {
    const file = buildVotes("g-1", "dev-2", "Alex", records, 5);
    expect(file.duels.map((d) => d.id)).toEqual(["d1", "d2"]);
    const r = parseShareFile(JSON.stringify(file));
    expect(r.kind).toBe("votes");
    if (r.kind === "votes") expect(r.votes).toEqual(file);
  });

  it("rejects damaged votes", () => {
    const bad = (duels: unknown[]) => JSON.stringify({ ...votes([]), duels });
    expectShareError(bad([{ id: "d", a: "f1", b: "f2", result: "maybe" }]));
    expectShareError(bad([{ id: "d", a: "f1", b: "f1", result: "a" }]));
    expectShareError(bad(["x"]));
  });
});

describe("merging friends' votes", () => {
  const ratings = () =>
    new Map<string, Ratable>([
      ["f1", { elo: 1500, wins: 0, losses: 0 }],
      ["f2", { elo: 1500, wins: 0, losses: 0 }],
    ]);

  it("applies each vote with the Elo update (K = 32)", () => {
    const faces = ratings();
    const res = mergeVotes(faces, new Set(), votes([{ id: "d1", a: "f1", b: "f2", result: "a", at: 1 }]));
    expect(res.applied).toHaveLength(1);
    expect(faces.get("f1")).toEqual({ elo: 1500 + ELO_K / 2, wins: 1, losses: 0 });
    expect(faces.get("f2")).toEqual({ elo: 1500 - ELO_K / 2, wins: 0, losses: 1 });
  });

  it("never counts the same vote twice", () => {
    const faces = ratings();
    const known = new Set<string>();
    const file = votes([
      { id: "d1", a: "f1", b: "f2", result: "a", at: 1 },
      { id: "d2", a: "f1", b: "f2", result: "b", at: 2 },
    ]);
    mergeVotes(faces, known, file);
    const snapshot = JSON.stringify([...faces]);
    const again = mergeVotes(faces, known, file);
    expect(again.applied).toHaveLength(0);
    expect(again.duplicates).toBe(2);
    expect(JSON.stringify([...faces])).toBe(snapshot);

    // A newer file repeats the old votes plus one new one: only the new one counts.
    const newer = votes([...file.duels, { id: "d3", a: "f2", b: "f1", result: "a", at: 3 }]);
    const res = mergeVotes(faces, known, newer);
    expect(res.applied.map((d) => d.id)).toEqual(["d3"]);
    expect(res.duplicates).toBe(2);
  });

  it("treats a tie as half a win and skips photos it doesn't know", () => {
    const faces = ratings();
    faces.get("f1")!.elo = 1600;
    const res = mergeVotes(
      faces,
      new Set(),
      votes([
        { id: "d1", a: "f1", b: "f2", result: "tie", at: 1 },
        { id: "d2", a: "f1", b: "gone", result: "a", at: 2 },
      ]),
    );
    expect(res.applied).toHaveLength(1);
    expect(res.unknown).toBe(1);
    expect(faces.get("f1")!.elo).toBeLessThan(1600);
    expect(faces.get("f2")!.elo).toBeGreaterThan(1500);
    expect(faces.get("f1")!.wins + faces.get("f1")!.losses).toBe(0);
  });

  it("applies votes oldest first", () => {
    const inOrder = ratings();
    const shuffled = ratings();
    const duels = [
      { id: "d1", a: "f1", b: "f2", result: "a" as const, at: 1 },
      { id: "d2", a: "f1", b: "f2", result: "a" as const, at: 2 },
      { id: "d3", a: "f2", b: "f1", result: "a" as const, at: 3 },
    ];
    mergeVotes(inOrder, new Set(), votes(duels));
    mergeVotes(shuffled, new Set(), votes([duels[2], duels[0], duels[1]]));
    expect(shuffled.get("f1")!.elo).toBeCloseTo(inOrder.get("f1")!.elo, 9);
  });
});

describe("helpers", () => {
  it("makes safe file names", () => {
    expect(slug("Biology 2B")).toBe("biology-2b");
    expect(slug("  ")).toBe("group");
    expect(slug("Ünïcödé / ../ x")).toBe("unicode-x");
  });

  it("cleans text", () => {
    expect(cleanText(42)).toBe("");
    expect(cleanText("  a\n\nb  ")).toBe("a b");
  });
});
