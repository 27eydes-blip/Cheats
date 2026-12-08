import Phaser from 'phaser';
import { computeViewport } from './core/viewport';
import { AttractScene } from './scenes/AttractScene';

const parent = document.getElementById('game')!;

function measure() {
  const vv = window.visualViewport;
  const w = vv ? vv.width : window.innerWidth;
  const h = vv ? vv.height : window.innerHeight;
  return computeViewport(w, h, window.devicePixelRatio || 1);
}

const vp = measure();
window.__hiveScale = vp.scale;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent,
  width: vp.width,
  height: vp.height,
  backgroundColor: '#120904',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  disableContextMenu: true,
  banner: false,
  scale: { mode: Phaser.Scale.NONE },
  render: { pixelArt: true, antialias: false, roundPixels: true, powerPreference: 'high-performance' },
  scene: [AttractScene],
});

function applyCss(v = measure()) {
  const c = game.canvas;
  if (!c) return;
  c.style.width = `${v.cssWidth}px`;
  c.style.height = `${v.cssHeight}px`;
}

game.events.once(Phaser.Core.Events.READY, () => applyCss(vp));

let pending = 0;
function onResize() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    const v = measure();
    window.__hiveScale = v.scale;
    if (v.width !== game.scale.gameSize.width || v.height !== game.scale.gameSize.height) game.scale.resize(v.width, v.height);
    applyCss(v);
  });
}
window.addEventListener('resize', onResize);
window.visualViewport?.addEventListener('resize', onResize);

export default game;
