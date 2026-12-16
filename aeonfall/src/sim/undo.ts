import { UNDO_LIMIT } from "./constants";
import type { World } from "./world";

/** One reversible stroke: original values of every tile it touched + entities it spawned. */
interface Stroke {
  idx: Int32Array;
  height: Float32Array;
  ground: Uint8Array;
  feature: Uint8Array;
  spawned: number[];
}

/** Records first-touch tile values during a stroke so the whole stroke can be reverted. */
export class UndoJournal {
  private readonly seen: Uint8Array;
  private idx: number[] = [];
  private height: number[] = [];
  private ground: number[] = [];
  private feature: number[] = [];
  private spawned: number[] = [];
  private open = false;
  readonly stack: Stroke[] = [];

  constructor(private readonly world: World) {
    this.seen = new Uint8Array(world.n);
  }

  get isOpen(): boolean {
    return this.open;
  }

  begin(): void {
    if (this.open) this.end();
    this.open = true;
  }

  /** Call before mutating tile i. */
  touch(i: number): void {
    if (!this.open || this.seen[i]) return;
    this.seen[i] = 1;
    const w = this.world;
    this.idx.push(i);
    this.height.push(w.height[i]);
    this.ground.push(w.ground[i]);
    this.feature.push(w.feature[i]);
  }

  noteSpawn(id: number): void {
    if (this.open) this.spawned.push(id);
  }

  end(): void {
    if (!this.open) return;
    this.open = false;
    for (const i of this.idx) this.seen[i] = 0;
    if (this.idx.length || this.spawned.length) {
      this.stack.push({
        idx: Int32Array.from(this.idx),
        height: Float32Array.from(this.height),
        ground: Uint8Array.from(this.ground),
        feature: Uint8Array.from(this.feature),
        spawned: this.spawned,
      });
      if (this.stack.length > UNDO_LIMIT) this.stack.shift();
    }
    this.idx = [];
    this.height = [];
    this.ground = [];
    this.feature = [];
    this.spawned = [];
  }

  /** Revert the latest stroke. Returns spawned entity ids to remove, or null if nothing to undo. */
  undo(): number[] | null {
    if (this.open) this.end();
    const s = this.stack.pop();
    if (!s) return null;
    const w = this.world;
    for (let k = s.idx.length - 1; k >= 0; k--) {
      const i = s.idx[k];
      w.height[i] = s.height[k];
      w.ground[i] = s.ground[k];
      w.feature[i] = s.feature[k];
      w.markDirty(i);
    }
    return s.spawned;
  }
}
