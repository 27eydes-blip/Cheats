/**
 * A* over a cost surface, for roads (land) and sea lanes (water). Scratch arrays are reused and
 * every search has a node budget, so a single call costs a bounded number of milliseconds.
 */
import { Feature, Ground } from "../constants";
import type { World } from "../world";

const SQRT2 = Math.SQRT2;
const DX = [1, 0, -1, 0, 1, 1, -1, -1];
const DY = [0, 1, 0, -1, 1, -1, 1, -1];

/** Movement cost of a land tile for road building (Infinity = impassable). */
export function landCost(world: World, i: number): number {
  const g = world.ground[i];
  if (g <= Ground.Shallow || g === Ground.Lava || g === Ground.Peak || g === Ground.Ice) return Infinity;
  if (world.road[i]) return 0.35;
  const r = world.river[i];
  if (r === 4) return Infinity; // lakes: go around
  let c = 1;
  switch (g) {
    case Ground.Jungle:
    case Ground.Swamp:
      c = 3;
      break;
    case Ground.Hills:
      c = 2.5;
      break;
    case Ground.Mountain:
      c = 6;
      break;
    case Ground.Snow:
    case Ground.Tundra:
      c = 1.8;
      break;
  }
  if (world.feature[i] === Feature.Tree) c += 1.2;
  if (r >= 2) c += 7; // a bridge is expensive, so roads share crossings
  else if (r === 1) c += 0.8;
  return c;
}

/** Cost of a water tile for ships (Infinity on land). City harbour tiles are passed as ends. */
export function seaCost(world: World, i: number): number {
  const g = world.ground[i];
  if (g <= Ground.Shallow) return g === Ground.Deep ? 1.1 : 1;
  if (world.river[i] >= 2) return 1.6;
  return Infinity;
}

class Heap {
  idx: Int32Array;
  key: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.idx = new Int32Array(cap);
    this.key = new Float32Array(cap);
  }
  push(i: number, k: number) {
    if (this.size === this.idx.length) {
      const ni = new Int32Array(this.idx.length * 2);
      ni.set(this.idx);
      const nk = new Float32Array(this.key.length * 2);
      nk.set(this.key);
      this.idx = ni;
      this.key = nk;
    }
    let p = this.size++;
    while (p > 0) {
      const q = (p - 1) >> 1;
      if (this.key[q] < k || (this.key[q] === k && this.idx[q] < i)) break;
      this.idx[p] = this.idx[q];
      this.key[p] = this.key[q];
      p = q;
    }
    this.idx[p] = i;
    this.key[p] = k;
  }
  pop(): number {
    const top = this.idx[0];
    const li = this.idx[--this.size];
    const lk = this.key[this.size];
    let p = 0;
    for (;;) {
      let c = p * 2 + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && (this.key[c + 1] < this.key[c] || (this.key[c + 1] === this.key[c] && this.idx[c + 1] < this.idx[c]))) c++;
      if (lk < this.key[c] || (lk === this.key[c] && li < this.idx[c])) break;
      this.idx[p] = this.idx[c];
      this.key[p] = this.key[c];
      p = c;
    }
    this.idx[p] = li;
    this.key[p] = lk;
    return top;
  }
}

export class PathFinder {
  private readonly g: Float32Array;
  private readonly came: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private gen = 0;
  private readonly heap = new Heap(1024);
  /** Nodes expanded by the last search (for budgets and benchmarks). */
  lastExpanded = 0;

  constructor(private readonly world: World) {
    this.g = new Float32Array(world.n);
    this.came = new Int32Array(world.n);
    this.stamp = new Uint32Array(world.n);
    this.closed = new Uint32Array(world.n);
  }

  /**
   * Cheapest path from tile `from` to tile `to` with 8-neighbour moves. `cost(i)` must be ≥ minCost.
   * The two end tiles are always enterable. Returns tile indices from → to, or null.
   */
  find(from: number, to: number, cost: (i: number) => number, minCost: number, budget = 60000): Int32Array | null {
    const { world } = this;
    const w = world.w;
    // A missing end (a harbor index of -1 after a town lost its harbor) has no path.
    if (!(from >= 0 && from < world.n && to >= 0 && to < world.n)) return null;
    if (++this.gen === 0xffffffff) {
      this.stamp.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const heap = this.heap;
    heap.size = 0;
    const tx = to % w;
    const ty = (to / w) | 0;
    const hfn = (i: number) => {
      const dx = Math.abs((i % w) - tx);
      const dy = Math.abs(((i / w) | 0) - ty);
      return (Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy)) * minCost;
    };
    this.g[from] = 0;
    this.stamp[from] = gen;
    this.came[from] = -1;
    heap.push(from, hfn(from));
    let expanded = 0;
    while (heap.size > 0) {
      const cur = heap.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      if (cur === to) break;
      if (++expanded > budget) {
        this.lastExpanded = expanded;
        return null;
      }
      const cx = cur % w;
      const cy = (cur / w) | 0;
      const gc = this.g[cur];
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k];
        const ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= world.h) continue;
        const ni = ny * w + nx;
        if (this.closed[ni] === gen) continue;
        let c = ni === to ? minCost : cost(ni);
        if (c === Infinity) continue;
        if (k >= 4) {
          // No corner cutting through impassable tiles.
          if (cost(cy * w + nx) === Infinity && cy * w + nx !== to) continue;
          if (cost(ny * w + cx) === Infinity && ny * w + cx !== to) continue;
          c *= SQRT2;
        }
        const ng = gc + c;
        if (this.stamp[ni] === gen && ng >= this.g[ni]) continue;
        this.stamp[ni] = gen;
        this.g[ni] = ng;
        this.came[ni] = cur;
        heap.push(ni, ng + hfn(ni));
      }
    }
    this.lastExpanded = expanded;
    if (this.closed[to] !== gen) return null;
    const out: number[] = [];
    for (let i = to; i !== -1; i = this.came[i]) {
      out.push(i);
      if (out.length > world.n) return null; // a broken chain: no path rather than a hang
    }
    out.reverse();
    return Int32Array.from(out);
  }
}
