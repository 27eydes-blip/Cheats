/**
 * A human-ish pilot for playtests and recorded footage: re-plans every 0.2-0.35 s (reaction time),
 * aims with noise that shrinks with skill, sidesteps hazards it sees, chases pollen and rings,
 * takes shortcuts when it decided to, and boosts when the meter is worth spending.
 * Drives a Race through the same inputs the scene gives it (drag + boost).
 */
import type { Race } from './race';
import { HAZARD_KINDS, ITEM, ITEMS, type Item } from '../world/items';

const isHaz = (it: Item): boolean => HAZARD_KINDS.has(it.kind) || it.kind === ITEM.knock;

export class Bot {
  private seed: number;
  private aimX = 0;
  private aimY = 0;
  private react = 0;
  readonly wantsCut: boolean;

  constructor(
    readonly skill: number,
    seed = 1,
  ) {
    this.seed = Math.max(1, Math.floor(seed)) % 2147483647 || 1;
    this.wantsCut = this.rnd() < 0.5;
  }

  rnd(): number {
    return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
  }

  /** Set the race's input for the next tick. */
  drive(r: Race): void {
    const c = r.pilot.cur;
    const z = r.zipS;
    const skill = this.skill;
    if (--this.react <= 0) {
      this.react = Math.round(12 + this.rnd() * 9 * (1.2 - skill));
      let tx = c.x;
      let ty = c.y;
      const ahead = ITEMS.filter((it) => it.s > z + 0.5 && it.s < z + 16 && !r.taken[it.id]);
      const haz = ahead.find((it) => isHaz(it) && Math.hypot(it.x - c.x, it.y - c.y) < 1.7);
      const cut = this.wantsCut ? ahead.find((it) => it.kind === ITEM.shortcut) : undefined;
      // item boxes when the slot is empty, a wall strip sometimes, else pollen and rings
      const box = r.item === 0 ? ahead.find((it) => it.kind === ITEM.box && it.s > z + 3) : undefined;
      const strip = (Math.floor(z / 300) & 1) === 0 && skill > 0.5 ? ahead.find((it) => it.kind === ITEM.strip && it.s > z + 2) : undefined;
      const want = box ?? strip ?? ahead.find((it) => it.kind === ITEM.pollen || it.kind === ITEM.ring);
      // a barrel roll on a clear stretch
      if (!haz && !ahead.some((it) => isHaz(it) && it.s < z + 10) && this.rnd() < 0.03 * skill) r.rollReq = this.rnd() < 0.5 ? -1 : 1;
      if (haz && this.rnd() < skill) {
        const dx = c.x - haz.x || 0.01;
        const dy = c.y - haz.y;
        const d = Math.hypot(dx, dy) || 1;
        tx = haz.x + (dx / d) * 1.9;
        ty = haz.y + (dy / d) * 1.9;
      } else if (cut) {
        tx = cut.x;
        ty = cut.y;
      } else if (want) {
        tx = want.x;
        ty = want.y;
      }
      this.aimX = tx + (this.rnd() - 0.5) * (1 - skill) * 1.2;
      this.aimY = ty + (this.rnd() - 0.5) * (1 - skill) * 1.2;
    }
    if (c.open > 0.5) {
      r.dragX += Math.max(-9, Math.min(9, (this.aimX - c.x) * 12));
      r.dragY += Math.max(-9, Math.min(9, -(this.aimY - c.y) * 12));
    } else {
      let d = Math.atan2(this.aimY, this.aimX) - Math.atan2(c.y, c.x);
      d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
      r.dragX += Math.max(-9, Math.min(9, d * 45));
      const rho = Math.hypot(this.aimX, this.aimY) / 0.95;
      r.dragY += Math.max(-4, Math.min(4, (rho - c.rho) * 60));
    }
    r.boostHeld = r.meter > 0.35 || (r.boostHeld && r.meter > 0.05);
    // items: a dash with a rival just ahead, a drop with one close behind, the rest at once
    if (r.item !== 0 && r.phase === 'racing') {
      let ahead = false;
      let behind = false;
      for (let i = 0; i < r.rivalS.length; i++) {
        const dz = r.rivalS[i]! - z;
        if (dz > 1.5 && dz < 8) ahead = true;
        if (dz < -2 && dz > -12) behind = true;
      }
      const k = r.item;
      if ((k === 1 && ahead) || ((k === 2 || k === 4) && behind) || k === 3 || k === 5 || k === 6 || this.rnd() < 0.004) r.useItem = true;
    }
  }
}
