import { describe, expect, it } from "vitest";
import {
  ELO_K,
  eloForPosition,
  eloUpdate,
  expectedScore,
  InsertionSession,
  maxDuelsFor,
  pickDuelPair,
  sortByRating,
  voteScore,
} from "../src/core/ranking";
import { mulberry32 } from "./synthetic";

/** Places `value` into `ranked` (best = highest first), answering duels truthfully. */
function place(ranked: number[], value: number) {
  const s = new InsertionSession(ranked, value);
  let duels = 0;
  while (!s.done) {
    s.answer(value > (s.opponent as number) ? "new" : "existing");
    duels++;
  }
  return { list: s.result(), duels, session: s };
}

describe("binary insertion", () => {
  it("places the first item without any duels", () => {
    const s = new InsertionSession<number>([], 5);
    expect(s.done).toBe(true);
    expect(s.result()).toEqual([5]);
    expect(s.maxSteps).toBe(0);
  });

  it("builds a correctly sorted list from random insertions", () => {
    const rand = mulberry32(42);
    for (let trial = 0; trial < 20; trial++) {
      const values = Array.from({ length: 1 + Math.floor(rand() * 40) }, () => rand());
      let list: number[] = [];
      for (const v of values) list = place(list, v).list;
      expect(list).toEqual(values.slice().sort((a, b) => b - a));
    }
  });

  it("needs at most ceil(log2(n + 1)) duels", () => {
    const rand = mulberry32(7);
    let list: number[] = [];
    for (let i = 0; i < 200; i++) {
      const v = rand();
      const { list: next, duels } = place(list, v);
      expect(duels).toBeLessThanOrEqual(maxDuelsFor(list.length));
      expect(duels).toBeLessThanOrEqual(Math.ceil(Math.log2(list.length + 1)));
      list = next;
    }
  });

  it("can place at the very top and the very bottom", () => {
    expect(place([9, 7, 5, 3], 10).list).toEqual([10, 9, 7, 5, 3]);
    expect(place([9, 7, 5, 3], 1).list).toEqual([9, 7, 5, 3, 1]);
  });

  it("asks about the middle item first", () => {
    const s = new InsertionSession(["a", "b", "c", "d", "e"], "x");
    expect(s.opponent).toBe("c");
    s.answer("new");
    expect(s.opponent).toBe("b");
  });

  it("places directly below the opponent on a tie", () => {
    const s = new InsertionSession(["a", "b", "c", "d", "e"], "x");
    s.answer("tie");
    expect(s.done).toBe(true);
    expect(s.result()).toEqual(["a", "b", "c", "x", "d", "e"]);
  });

  it("supports undo", () => {
    const s = new InsertionSession(["a", "b", "c", "d"], "x");
    const first = s.opponent;
    s.answer("new");
    expect(s.opponent).not.toBe(first);
    s.undo();
    expect(s.opponent).toBe(first);
    expect(s.step).toBe(0);
    s.answer("tie");
    s.undo();
    expect(s.done).toBe(false);
  });

  it("reports progress from 0 to 1", () => {
    const s = new InsertionSession([1, 2, 3, 4, 5, 6, 7], 0);
    expect(s.progress).toBe(0);
    s.answer("existing");
    expect(s.progress).toBeGreaterThan(0);
    while (!s.done) s.answer("existing");
    expect(s.progress).toBe(1);
  });

  it("throws if answered after it is done", () => {
    const s = new InsertionSession([], 1);
    expect(() => s.answer("new")).toThrow();
  });
});

describe("Elo", () => {
  it("uses K = 32", () => {
    const [a, b] = eloUpdate(1500, 1500, 1);
    expect(a).toBe(1500 + ELO_K / 2);
    expect(b).toBe(1500 - ELO_K / 2);
  });

  it("keeps the total rating constant and moves less for expected wins", () => {
    const [a, b] = eloUpdate(1700, 1500, 1);
    expect(a + b).toBeCloseTo(3200, 9);
    expect(a - 1700).toBeLessThan(16);
    const [c] = eloUpdate(1500, 1700, 1);
    expect(c - 1500).toBeGreaterThan(16);
  });

  it("gives 50% expected score for equal ratings", () => {
    expect(expectedScore(1400, 1400)).toBe(0.5);
    expect(expectedScore(1800, 1400)).toBeCloseTo(10 / 11, 9);
  });

  it("assigns placement ratings that keep the list sorted", () => {
    expect(eloForPosition(undefined, undefined)).toBe(1500);
    expect(eloForPosition(undefined, 1500)).toBeGreaterThan(1500);
    expect(eloForPosition(1500, undefined)).toBeLessThan(1500);
    expect(eloForPosition(1600, 1500)).toBe(1550);

    // Place 30 items in random order, giving each a rating from its neighbours.
    const rand = mulberry32(3);
    let items: { id: string; elo: number; createdAt: number; truth: number }[] = [];
    for (let i = 0; i < 30; i++) {
      const truth = rand();
      const s = new InsertionSession(items, { id: `f${i}`, elo: 0, createdAt: i, truth });
      while (!s.done) s.answer(truth > (s.opponent as { truth: number }).truth ? "new" : "existing");
      const k = s.insertIndex;
      s.item.elo = eloForPosition(items[k - 1]?.elo, items[k]?.elo);
      items = sortByRating(s.result());
    }
    const truths = items.map((x) => x.truth);
    expect(truths).toEqual(truths.slice().sort((a, b) => b - a));
  });
});

describe("vote score", () => {
  it("is 0-10, monotonic in rating, and 5 for the average", () => {
    const elos = [1300, 1450, 1500, 1550, 1700];
    const scores = elos.map((e) => voteScore(e, elos));
    for (const s of scores) {
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThan(10);
    }
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeGreaterThan(scores[i - 1]);
    expect(voteScore(1500, [1400, 1600])).toBeCloseTo(5, 9);
    expect(voteScore(1500, [1500])).toBe(5);
  });
});

describe("duel pairing", () => {
  const faces = Array.from({ length: 6 }, (_, i) => ({
    id: `f${i}`,
    elo: 1500 + i * 10,
    createdAt: i,
    wins: 0,
    losses: 0,
  }));

  it("returns null with fewer than two faces", () => {
    expect(pickDuelPair(faces.slice(0, 1))).toBeNull();
  });

  it("always picks two different faces", () => {
    const rand = mulberry32(9);
    for (let i = 0; i < 500; i++) {
      const pair = pickDuelPair(faces, rand);
      expect(pair).not.toBeNull();
      expect(pair?.[0].id).not.toBe(pair?.[1].id);
    }
  });

  it("avoids repeating the previous pair when it can", () => {
    const rand = mulberry32(10);
    for (let i = 0; i < 200; i++) {
      const pair = pickDuelPair(faces, rand, ["f0", "f1"]);
      const ids = pair?.map((f) => f.id).sort();
      expect(ids).not.toEqual(["f0", "f1"]);
    }
  });
});
