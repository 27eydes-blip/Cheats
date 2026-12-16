/// <reference lib="webworker" />
import { TICKS_PER_SECOND } from "./constants";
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

ctx.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    switch (msg.t) {
      case "init": {
        engine = Engine.create(msg.size, msg.seed, (fraction, label) =>
          post({ t: "progress", fraction, label }),
        );
        if (msg.bench) engine.scatter(msg.bench);
        const { world } = engine;
        post({
          t: "ready",
          w: world.w,
          h: world.h,
          seed: world.seed,
          height: world.height.slice(),
          ground: world.ground.slice(),
          feature: world.feature.slice(),
        });
        world.clearDirty();
        last = secondStart = performance.now();
        loop();
        break;
      }
      case "cmd":
        engine?.push(msg.cmd);
        break;
      case "pull": {
        if (!engine) return;
        const d = engine.world.drainDirty();
        const ents = engine.ents.pack();
        const tickMs = 1000 / TICKS_PER_SECOND;
        post(
          {
            t: "frame",
            alpha: engine.paused ? 1 : Math.min(1, acc / tickMs),
            speed: engine.speed,
            paused: engine.paused,
            diffIdx: d.idx,
            diffGround: d.ground,
            diffHeight: d.height,
            diffFeature: d.feature,
            ents,
            stats: engine.stats(ticksPerSec),
          },
          [d.idx.buffer, d.ground.buffer, d.height.buffer, d.feature.buffer, ents.buffer],
        );
        break;
      }
    }
  } catch (e) {
    post({ t: "error", message: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
  }
};
