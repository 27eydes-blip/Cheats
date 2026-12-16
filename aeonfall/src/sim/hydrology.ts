import { Ground, SEA_LEVEL, isWater } from "./constants";
import type { World } from "./world";

export const RIVER_LAKE = 4;
export const RIVER_DIST_CAP = 15;
/** Lowest a river bed may be carved, so channels never turn into open sea. */
export const RIVER_BED_FLOOR = SEA_LEVEL + 0.003;

const NX = [-1, 0, 1, -1, 1, -1, 0, 1];
const NY = [-1, -1, -1, 0, 0, 1, 1, 1];

/** Binary min-heap of tile indices keyed by float height; ties broken by index (deterministic). */
class MinHeap {
  private readonly idx: Int32Array;
  private readonly key: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.idx = new Int32Array(cap);
    this.key = new Float32Array(cap);
  }
  clear() {
    this.size = 0;
  }
  private less(a: number, b: number) {
    const ka = this.key[a];
    const kb = this.key[b];
    return ka < kb || (ka === kb && this.idx[a] < this.idx[b]);
  }
  private swap(a: number, b: number) {
    const ti = this.idx[a];
    this.idx[a] = this.idx[b];
    this.idx[b] = ti;
    const tk = this.key[a];
    this.key[a] = this.key[b];
    this.key[b] = tk;
  }
  push(i: number, k: number) {
    let c = this.size++;
    this.idx[c] = i;
    this.key[c] = k;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (!this.less(c, p)) break;
      this.swap(c, p);
      c = p;
    }
  }
  pop(): number {
    const top = this.idx[0];
    const last = --this.size;
    if (last > 0) {
      this.idx[0] = this.idx[last];
      this.key[0] = this.key[last];
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < last && this.less(l, m)) m = l;
        if (r < last && this.less(r, m)) m = r;
        if (m === c) break;
        this.swap(c, m);
        c = m;
      }
    }
    return top;
  }
}

/** Is this tile a drainage sink (sea, lake below sea level, map edge)? */
function isSink(world: World, i: number): boolean {
  const g = world.ground[i];
  return isWater(g) || g === Ground.Ice || world.height[i] < SEA_LEVEL;
}

/**
 * Hydrology: priority-flood depression filling gives every land tile a downhill receiver,
 * then rain (weighted by moisture) is accumulated downstream. Big flows become rivers,
 * filled depressions become lakes. Pure function of height/moisture/ground → deterministic.
 */
export class Hydrology {
  readonly receiver: Int32Array;
  readonly order: Int32Array;
  readonly filled: Float32Array;
  private readonly visited: Uint8Array;
  private readonly heap: MinHeap;
  private readonly queue: Int32Array;
  /** Rain units needed to form the smallest stream. */
  riverThreshold: number;
  lakeDepth = 0.007;

  constructor(private readonly world: World) {
    const n = world.n;
    this.receiver = new Int32Array(n);
    this.order = new Int32Array(n);
    this.filled = new Float32Array(n);
    this.visited = new Uint8Array(n);
    this.heap = new MinHeap(n);
    this.queue = new Int32Array(n);
    this.riverThreshold = 90;
  }

  /** Drainage tree + flow accumulation into world.flow. */
  computeFlow(): void {
    const { world, receiver, order, filled, visited, heap } = this;
    const { w, h, height, moisture, flow } = world;
    visited.fill(0);
    heap.clear();
    for (let i = 0; i < world.n; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      if (isSink(world, i) || x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        filled[i] = height[i];
        receiver[i] = -1;
        visited[i] = 1;
        heap.push(i, filled[i]);
      }
    }
    let k = 0;
    while (heap.size > 0) {
      const c = heap.pop();
      order[k++] = c;
      const cx = c % w;
      const cy = (c / w) | 0;
      const fc = filled[c];
      for (let d = 0; d < 8; d++) {
        const nx = cx + NX[d];
        const ny = cy + NY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nb = ny * w + nx;
        if (visited[nb]) continue;
        visited[nb] = 1;
        receiver[nb] = c;
        const fh = height[nb] > fc + 1e-5 ? height[nb] : fc + 1e-5;
        filled[nb] = fh;
        heap.push(nb, fh);
      }
    }
    // Accumulate from the highest (last popped) tiles down to the sinks.
    for (let i = 0; i < world.n; i++) flow[i] = isSink(world, i) ? 0 : 0.25 + moisture[i];
    for (let j = k - 1; j >= 0; j--) {
      const i = order[j];
      const r = receiver[i];
      if (r >= 0) flow[r] += flow[i];
    }
  }

  /** Classify a tile's river value from flow / depression depth. */
  riverValue(i: number): number {
    const world = this.world;
    if (isSink(world, i) || world.ground[i] === Ground.Lava) return 0;
    if (this.filled[i] - world.height[i] > this.lakeDepth) return RIVER_LAKE;
    const f = world.flow[i];
    const t = this.riverThreshold;
    return f > t * 16 ? 3 : f > t * 4 ? 2 : f > t ? 1 : 0;
  }

  /**
   * Recompute flow and rivers. Tiles whose river value changes are marked dirty.
   * Returns how many tiles changed.
   */
  update(): number {
    this.computeFlow();
    const { world } = this;
    let changed = 0;
    for (let i = 0; i < world.n; i++) {
      const v = this.riverValue(i);
      if (v !== world.river[i]) {
        world.river[i] = v;
        world.markDirty(i);
        changed++;
      }
    }
    this.computeRiverDist();
    return changed;
  }

  /** Multi-source BFS distance to the nearest river/lake tile (4-neighbour, capped). */
  computeRiverDist(): void {
    const { world, queue } = this;
    const { w, h, river, riverDist } = world;
    let head = 0;
    let tail = 0;
    for (let i = 0; i < world.n; i++) {
      if (river[i]) {
        riverDist[i] = 0;
        queue[tail++] = i;
      } else riverDist[i] = RIVER_DIST_CAP;
    }
    while (head < tail) {
      const c = queue[head++];
      const d = riverDist[c] + 1;
      if (d >= RIVER_DIST_CAP) continue;
      const x = c % w;
      const y = (c / w) | 0;
      if (x > 0 && riverDist[c - 1] > d) { riverDist[c - 1] = d; queue[tail++] = c - 1; }
      if (x < w - 1 && riverDist[c + 1] > d) { riverDist[c + 1] = d; queue[tail++] = c + 1; }
      if (y > 0 && riverDist[c - w] > d) { riverDist[c - w] = d; queue[tail++] = c - w; }
      if (y < h - 1 && riverDist[c + w] > d) { riverDist[c + w] = d; queue[tail++] = c + w; }
    }
  }
}

/** Cut river channels into the terrain (worldgen). Bigger rivers cut deeper. */
export function carveRivers(world: World, depth: number): void {
  const { height, river } = world;
  for (let i = 0; i < world.n; i++) {
    const r = river[i];
    if (r === 0 || r === RIVER_LAKE) continue;
    height[i] = Math.max(RIVER_BED_FLOOR, height[i] - depth * r);
  }
}

/**
 * Thermal erosion: material slides off slopes steeper than `talus` toward the lowest
 * neighbour. Uses a delta buffer so results don't depend on scan direction.
 */
export function thermalErode(world: World, iterations: number, talus = 0.012, rate = 0.25): void {
  const { w, h, height } = world;
  const delta = new Float32Array(world.n);
  for (let it = 0; it < iterations; it++) {
    delta.fill(0);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const hi = height[i];
        let lo = i;
        let ld = 0;
        const a = hi - height[i - 1]; if (a > ld) { ld = a; lo = i - 1; }
        const b = hi - height[i + 1]; if (b > ld) { ld = b; lo = i + 1; }
        const c = hi - height[i - w]; if (c > ld) { ld = c; lo = i - w; }
        const d = hi - height[i + w]; if (d > ld) { ld = d; lo = i + w; }
        if (ld > talus) {
          const m = (ld - talus) * rate * 0.5;
          delta[i] -= m;
          delta[lo] += m;
        }
      }
    }
    for (let i = 0; i < world.n; i++) height[i] = Math.min(1, Math.max(0, height[i] + delta[i]));
  }
}

/**
 * Slow runtime erosion for a band of rows: river beds deepen over the centuries.
 * Tiles are marked dirty only when the change becomes visible (height bucket changes).
 */
export function erodeRows(world: World, y0: number, y1: number, amount: number): void {
  const { w, height, river } = world;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = river[i];
      if (r === 0 || r === RIVER_LAKE) continue;
      const before = height[i];
      if (before <= RIVER_BED_FLOOR) continue;
      const after = Math.max(RIVER_BED_FLOOR, before - amount * r);
      height[i] = after;
      if (Math.floor(before * 400) !== Math.floor(after * 400)) world.markDirty(i);
    }
  }
}
