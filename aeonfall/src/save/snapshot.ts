import { Engine } from "../sim/engine";
import { World } from "../sim/world";

/**
 * Binary world snapshot (uncompressed). Layout:
 *   "AEON" | u32 version | u32 headerBytes | header JSON (utf-8) | sections…
 * Each section is the raw little-endian bytes of one typed array, in header.sections order.
 * Derived data (flow, river distance) is recomputed on load instead of stored.
 */
/** 2: civ state (cities, relations, routes, wars, chronicle) and the road layer. 1 still loads. */
export const SNAPSHOT_VERSION = 2;
const MAGIC = [0x41, 0x45, 0x4f, 0x4e]; // "AEON"

type TA = Float32Array | Uint8Array | Uint16Array | Int32Array | Int16Array | Int8Array | Uint32Array;
type Kind = "f32" | "u8" | "u16" | "i32" | "i16" | "i8" | "u32";

interface Section {
  name: string;
  kind: Kind;
  length: number;
}

export interface SnapshotHeader {
  v: number;
  seed: number;
  label: string;
  w: number;
  h: number;
  tick: number;
  entityCap: number;
  ents: { hi: number; count: number; freeTop: number };
  rng: { brush: number[]; agents: number[]; spawn: number[]; civ?: number[]; forces?: number[] };
  civ?: ReturnType<Engine["civ"]["toJSON"]>;
  forces?: ReturnType<Engine["forces"]["toJSON"]>;
  sched: Engine["sched"];
  sections: Section[];
}

function kindOf(a: TA): Kind {
  if (a instanceof Float32Array) return "f32";
  if (a instanceof Uint16Array) return "u16";
  if (a instanceof Int32Array) return "i32";
  if (a instanceof Int16Array) return "i16";
  if (a instanceof Int8Array) return "i8";
  if (a instanceof Uint32Array) return "u32";
  return "u8";
}

function bytesOf(a: TA): Uint8Array {
  return new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
}

function worldLayers(w: World) {
  return { height: w.height, moisture: w.moisture, temp: w.temp, ground: w.ground, feature: w.feature, river: w.river, cover: w.cover, road: w.road };
}

/** Serialize the whole engine state. */
export function encodeSnapshot(e: Engine): Uint8Array {
  const { world, ents } = e;
  const arrays: [string, TA][] = [];
  for (const [k, v] of Object.entries(worldLayers(world))) arrays.push([`w.${k}`, v]);
  const es = ents.stateArrays();
  for (const [k, v] of Object.entries(es)) {
    const len = k === "free" ? ents.freeCount : ents.hi;
    arrays.push([`e.${k}`, v.subarray(0, len)]);
  }
  for (const [k, v] of Object.entries(e.civ.arrays())) arrays.push([`c.${k}`, v]);
  const header: SnapshotHeader = {
    v: SNAPSHOT_VERSION,
    seed: world.seed,
    label: e.label,
    w: world.w,
    h: world.h,
    tick: e.tick,
    entityCap: ents.cap,
    ents: { hi: ents.hi, count: ents.count, freeTop: ents.freeCount },
    rng: { brush: e.rngBrush.getState(), agents: e.rngAgents.getState(), spawn: e.rngSpawn.getState(), civ: e.rngCiv.getState(), forces: e.rngForces.getState() },
    sched: { ...e.sched },
    civ: e.civ.toJSON(),
    forces: e.forces.toJSON(),
    sections: arrays.map(([name, a]) => ({ name, kind: kindOf(a), length: a.length })),
  };
  const hb = new TextEncoder().encode(JSON.stringify(header));
  const headLen = 12 + hb.length;
  const pad = (4 - (headLen % 4)) % 4;
  let total = headLen + pad;
  for (const [, a] of arrays) total += a.byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set(MAGIC, 0);
  dv.setUint32(4, SNAPSHOT_VERSION, true);
  dv.setUint32(8, hb.length, true);
  out.set(hb, 12);
  let off = headLen + pad;
  for (const [, a] of arrays) {
    out.set(bytesOf(a), off);
    off += a.byteLength;
  }
  return out;
}

export function readHeader(bytes: Uint8Array): SnapshotHeader {
  if (bytes.length < 12 || MAGIC.some((m, i) => bytes[i] !== m)) throw new Error("Not an AEONFALL world snapshot");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const v = dv.getUint32(4, true);
  if (v > SNAPSHOT_VERSION) throw new Error(`Snapshot version ${v} is newer than this game (${SNAPSHOT_VERSION})`);
  const len = dv.getUint32(8, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + len)));
}

/** Rebuild an Engine from snapshot bytes. */
export function decodeSnapshot(bytes: Uint8Array): Engine {
  const header = readHeader(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headLen = 12 + dv.getUint32(8, true);
  let off = headLen + ((4 - (headLen % 4)) % 4);
  const world = new World(header.w, header.h, header.seed);
  const e = new Engine(world, header.entityCap);
  const targets: Record<string, TA> = {};
  for (const [k, v] of Object.entries(worldLayers(world))) targets[`w.${k}`] = v;
  for (const [k, v] of Object.entries(e.ents.stateArrays())) targets[`e.${k}`] = v;
  for (const [k, v] of Object.entries(e.civ.arrays())) targets[`c.${k}`] = v;
  const size: Record<Kind, number> = { f32: 4, u8: 1, u16: 2, i32: 4, i16: 2, i8: 1, u32: 4 };
  for (const s of header.sections) {
    const nbytes = s.length * size[s.kind];
    const dst = targets[s.name];
    if (!dst) throw new Error(`Unknown snapshot section ${s.name}`);
    if (s.length > dst.length) throw new Error(`Snapshot section ${s.name} is too large`);
    new Uint8Array(dst.buffer, dst.byteOffset, nbytes).set(bytes.subarray(off, off + nbytes));
    off += nbytes;
  }
  e.ents.restoreCounters(header.ents.hi, header.ents.count, header.ents.freeTop);
  e.rngBrush.setState(header.rng.brush);
  e.rngAgents.setState(header.rng.agents);
  e.rngSpawn.setState(header.rng.spawn);
  if (header.civ) e.civ.restoreJSON(header.civ);
  if (header.rng.civ) e.rngCiv.setState(header.rng.civ);
  if (header.forces) e.forces.restoreJSON(header.forces);
  if (header.rng.forces) e.rngForces.setState(header.rng.forces);
  e.tick = header.tick;
  e.label = header.label ?? "";
  Object.assign(e.sched, header.sched);
  // Derived layers: flow (for display) and distance-to-river (for floods).
  e.hydro.computeFlow();
  e.hydro.computeRiverDist();
  world.clearDirty();
  return e;
}
