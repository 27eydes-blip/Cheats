/// <reference lib="webworker" />
import { deflate, inflate } from "../save/codec";
import { decodeSnapshot, encodeSnapshot } from "../save/snapshot";
import { TICKS_PER_SECOND } from "./constants";
import { seasonOf } from "./calendar";
import { Engine } from "./engine";
import type { FromWorker, ToWorker } from "./protocol";

/** Thin worker shell: owns the Engine, runs the fixed-timestep loop, answers frame pulls. */
const ctx = self as unknown as DedicatedWorkerGlobalScope;
let engine: Engine | null = null;
let acc = 0;
let last = 0;
let ticksThisSecond = 0;
let ticksPerSec = 0;
let secondStart = 0;
let looping = false;
let lastCivVersion = -1;
let lastFireVersion = -1;
let civFrames = 0;
/** City views go out at most every this many frames (they change a few times per second). */
const CIV_FRAME_EVERY = 6;
const MAX_TICKS_PER_LOOP = 60;

function post(msg: FromWorker, transfer: Transferable[] = []) {
  ctx.postMessage(msg, transfer);
}

function loop() {
  if (!engine) return;
  const t = performance.now();
  const dt = Math.min(250, t - last);
  last = t;
  if (!engine.paused) {
    acc += dt * engine.speed;
    const tickMs = 1000 / TICKS_PER_SECOND;
    let n = 0;
    while (acc >= tickMs && n < MAX_TICKS_PER_LOOP) {
      engine.step();
      acc -= tickMs;
      n++;
    }
    if (n === MAX_TICKS_PER_LOOP) acc = 0; // fell behind: drop time instead of spiralling
    ticksThisSecond += n;
  } else {
    engine.applyCommands();
    acc = 0;
  }
  if (t - secondStart >= 1000) {
    ticksPerSec = ticksThisSecond;
    ticksThisSecond = 0;
    secondStart = t;
  }
  setTimeout(loop, 8);
}

/** Send the full world to the main thread and (re)start the loop. */
function startWorld(e: Engine) {
  engine = e;
  const { world } = e;
  post({
    t: "ready",
    w: world.w,
    h: world.h,
    seed: world.seed,
    label: e.label,
    tick: e.tick,
    height: world.height.slice(),
    ground: world.ground.slice(),
    feature: world.feature.slice(),
    river: world.river.slice(),
    cover: world.cover.slice(),
    road: world.road.slice(),
    civ: e.civ.view(),
  });
  lastCivVersion = e.civ.version;
  lastFireVersion = -1;
  civFrames = 0;
  world.clearDirty();
  acc = 0;
  last = secondStart = performance.now();
  if (!looping) {
    looping = true;
    loop();
  }
}

ctx.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    switch (msg.t) {
      case "init": {
        const e = Engine.create(msg.size, msg.seed, (fraction, label) => post({ t: "progress", fraction, label }));
        e.label = msg.label;
        if (msg.bench) e.scatter(msg.bench);
        startWorld(e);
        break;
      }
      case "load": {
        post({ t: "progress", fraction: 0.2, label: "Unpacking the world" });
        const bytes = await inflate(new Uint8Array(msg.data));
        post({ t: "progress", fraction: 0.6, label: "Remembering every grain of sand" });
        startWorld(decodeSnapshot(bytes));
        break;
      }
      case "snapshot": {
        if (!engine) return;
        // Commands queued so far belong to the saved state.
        engine.applyCommands();
        const tick = engine.tick;
        const packed = await deflate(encodeSnapshot(engine));
        const data = packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer;
        post({ t: "snapshot", id: msg.id, data, tick }, [data]);
        break;
      }
      case "cmd":
        engine?.push(msg.cmd);
        break;
      case "cityInfo":
        if (!engine) return;
        engine.applyCommands();
        post({ t: "cityInfo", req: msg.req, info: engine.civ.cityInfo(msg.id) });
        break;
      case "entityInfo":
        if (!engine) return;
        post({ t: "entityInfo", req: msg.req, info: engine.civ.entityInfo(msg.x, msg.y, msg.r) });
        break;
      case "pull": {
        if (!engine) return;
        const d = engine.world.drainDirty();
        const ents = engine.ents.pack(seasonOf(engine.tick));
        const tickMs = 1000 / TICKS_PER_SECOND;
        let civ;
        if (++civFrames >= CIV_FRAME_EVERY && engine.civ.version !== lastCivVersion) {
          civ = engine.civ.view();
          lastCivVersion = engine.civ.version;
          civFrames = 0;
        }
        let fires: Int32Array | undefined;
        if (engine.forces.version !== lastFireVersion) {
          fires = engine.forces.fireList();
          lastFireVersion = engine.forces.version;
        }
        const fx = engine.forces.fxList();
        post(
          {
            t: "frame",
            alpha: engine.paused ? 1 : Math.min(1, acc / tickMs),
            speed: engine.speed,
            paused: engine.paused,
            diff: d,
            ents,
            stats: engine.stats(ticksPerSec),
            civ,
            events: engine.civ.drainEvents(),
            fires,
            fx,
          },
          [...(fires ? [fires.buffer] : []), fx.buffer, d.idx.buffer, d.ground.buffer, d.height.buffer, d.feature.buffer, d.river.buffer, d.cover.buffer, d.road.buffer, ents.buffer],
        );
        break;
      }
    }
  } catch (e) {
    post({ t: "error", message: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
  }
};
