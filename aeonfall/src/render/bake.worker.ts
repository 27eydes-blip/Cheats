/// <reference lib="webworker" />
/**
 * Bakes war-unit sprites off the main thread. A first sighting of a ship, plane or tank at a new
 * heading used to cost a whole frame (40–60 ms on a phone); now the screen keeps drawing with the
 * nearest heading already baked until this worker sends the exact one.
 */
import { headingOf, hexRgb, rasterUnit, unitModel, type UnitKind, type UnitModel } from "./warart";

export interface BakeRequest {
  key: string;
  kind: UnitKind;
  era: number;
  hd: number;
  frame: number;
  team: string;
  /** Owner's people (national jet designs), -1 for none. */
  people: number;
}

export interface BakeReply {
  key: string;
  w: number;
  h: number;
  px: ArrayBuffer;
  shadow: ArrayBuffer | null;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const models = new Map<string, UnitModel>();

ctx.onmessage = (ev: MessageEvent<BakeRequest>) => {
  const { key, kind, era, hd, frame, team, people } = ev.data;
  const mk = `${kind}|${era}|${frame}|${team}|${people}`;
  let m = models.get(mk);
  if (!m) {
    m = unitModel(kind, era, frame, hexRgb(team), people);
    models.set(mk, m);
    if (models.size > 200) models.delete(models.keys().next().value!);
  }
  const art = rasterUnit(m, headingOf(hd), frame);
  const px = art.px.buffer.slice(0) as ArrayBuffer;
  const shadow = art.shadow ? (art.shadow.buffer.slice(0) as ArrayBuffer) : null;
  const reply: BakeReply = { key, w: art.w, h: art.h, px, shadow };
  ctx.postMessage(reply, shadow ? [px, shadow] : [px]);
};
