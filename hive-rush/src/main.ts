import Phaser from 'phaser';
import { availableSize, chooseResolution, setGpuFast } from './core/display';
import { probeGpu } from './core/gpu';
import { readDevFlags } from './core/settings';
import { HiveScene } from './scenes/HiveScene';

const flags = readDevFlags();
// Round 41: the 2-3x smooth presentation only where the GPU can fill it (not software WebGL)
const gpu = flags.pixel || flags.noPost ? { fast: false, ms: -1, renderer: '' } : probeGpu();
setGpuFast(flags.hiOut || gpu.fast);
(window as unknown as { __gpu: unknown }).__gpu = gpu;
const res = chooseResolution(availableSize().w, availableSize().h, window.devicePixelRatio || 1, !flags.pixel);

const game = new Phaser.Game({
  // WebGL for the post-FX pipeline; Canvas fallback (no post-FX) where WebGL is unavailable
  type: flags.noPost && flags.backend !== 'graphics' ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game',
  width: res.width * res.out,
  height: res.height * res.out,
  backgroundColor: '#000000',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  banner: false,
  disableContextMenu: true,
  audio: { noAudio: true },
  scale: { mode: Phaser.Scale.NONE },
  fps: { smoothStep: false },
  render: {
    antialias: false,
    antialiasGL: false,
    pixelArt: true,
    roundPixels: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: flags.capture,
  },
  scene: [HiveScene],
});

(window as unknown as { __game: Phaser.Game }).__game = game;
