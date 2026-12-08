import Phaser from 'phaser';
import { packedToRGB24 } from '../color';
import { BLEND_ADD, CMD_STRIDE, OP_CIRCLE, OP_LINE, OP_POLY, OP_RECT, type DisplayList } from '../displaylist';
import type { RenderBackend } from './backend';

/**
 * Phaser Graphics backend (benchmark candidate): primitives become WebGL triangles batched by
 * Phaser. Additive primitives go to a second Graphics object with ADD blending.
 */
export class GraphicsBackend implements RenderBackend {
  readonly name = 'graphics';
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly gAdd: Phaser.GameObjects.Graphics;
  private readonly pts: Phaser.Math.Vector2[] = [];

  constructor(scene: Phaser.Scene, depth = 0) {
    this.g = scene.add.graphics().setDepth(depth);
    this.gAdd = scene.add.graphics().setDepth(depth + 0.5).setBlendMode(Phaser.BlendModes.ADD);
    for (let i = 0; i < 16; i++) this.pts.push(new Phaser.Math.Vector2());
  }

  resize(): void {}

  draw(lists: readonly DisplayList[], clearCol: number): void {
    const g = this.g;
    const ga = this.gAdd;
    g.clear();
    ga.clear();
    g.fillStyle(packedToRGB24(clearCol >>> 0), 1);
    g.fillRect(0, 0, 4096, 4096);
    for (const list of lists) {
      const c = list.cmd;
      const f = list.f;
      for (let i = 0; i < list.nCmd; i++) {
        const o = i * CMD_STRIDE;
        const op = c[o]!;
        const off = c[o + 1]!;
        const n = c[o + 2]!;
        const add = c[o + 6]! === BLEND_ADD;
        const target = add ? ga : g;
        const alpha = c[o + 6]! === 0 ? 1 : c[o + 7]! / 255;
        const col = packedToRGB24((c[o + 5]! >= 8 ? c[o + 4]! : c[o + 3]!) >>> 0);
        if (op === OP_POLY) {
          target.fillStyle(col, alpha);
          const pts = this.pts.slice(0, Math.min(n, 16));
          for (let k = 0; k < pts.length; k++) pts[k]!.set(f[off + k * 2]!, f[off + k * 2 + 1]!);
          target.fillPoints(pts, true);
        } else if (op === OP_LINE) {
          target.lineStyle(1, col, alpha);
          target.lineBetween(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!);
        } else if (op === OP_CIRCLE) {
          target.fillStyle(col, alpha);
          target.fillCircle(f[off]!, f[off + 1]!, Math.max(0.5, f[off + 2]!));
        } else if (op === OP_RECT) {
          target.fillStyle(col, alpha);
          target.fillRect(f[off]!, f[off + 1]!, f[off + 2]!, f[off + 3]!);
        }
      }
    }
  }

  present(): void {}

  setVisible(v: boolean): void {
    this.g.setVisible(v);
    this.gAdd.setVisible(v);
  }
}
