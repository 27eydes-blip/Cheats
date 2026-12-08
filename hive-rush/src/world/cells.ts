/**
 * Cell-type system. Each honeycomb cell's material is a pure function of (row, column) and the
 * zone blend at that row: a stateless hash picks the zone (dithered across the 40 m blend) and
 * then a weighted cell type. No storage, identical on every device.
 */
import { hash01 } from '../core/rng';
import { COLS } from './geometry';
import { CELL, ZONES, zoneMixAt, type ZoneMix } from './zones';

const m: ZoneMix = { a: 0, b: 0, w: 0 };

export function cellTypeAt(row: number, col: number, rowZ: number): number {
  zoneMixAt(rowZ, m);
  const zi = m.w > 0 && hash01(row, col, 3) < m.w ? m.b : m.a;
  const cum = ZONES[zi]!.cumWeights;
  const h = hash01(row, col, 11);
  for (let i = 0; i < cum.length; i++) if (h < cum[i]!) return i;
  return CELL.plain;
}

export function isEmissive(type: number): boolean {
  return type === CELL.honey || type === CELL.royal;
}

/** Ring cache of cell types for the rows currently on screen. */
export class CellTypeCache {
  private readonly size = 256;
  private readonly rows = new Int32Array(this.size).fill(-2147483648);
  private readonly types = new Uint8Array(this.size * COLS);

  constructor(private readonly rowPitch: number) {}

  get(row: number, col: number): number {
    const slot = ((row % this.size) + this.size) % this.size;
    if (this.rows[slot] !== row) {
      this.rows[slot] = row;
      const z = row * this.rowPitch;
      for (let c = 0; c < COLS; c++) this.types[slot * COLS + c] = cellTypeAt(row, c, z);
    }
    return this.types[slot * COLS + (((col % COLS) + COLS) % COLS)]!;
  }

  /** Number of emissive (honey / royal) neighbours, for the cheap glow term. */
  emissiveNeighbours(row: number, col: number): number {
    const odd = row & 1;
    let n = 0;
    if (isEmissive(this.get(row, col - 1))) n++;
    if (isEmissive(this.get(row, col + 1))) n++;
    const c0 = odd ? col : col - 1;
    if (isEmissive(this.get(row - 1, c0))) n++;
    if (isEmissive(this.get(row - 1, c0 + 1))) n++;
    if (isEmissive(this.get(row + 1, c0))) n++;
    if (isEmissive(this.get(row + 1, c0 + 1))) n++;
    return n;
  }
}
