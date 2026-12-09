/**
 * The glitch catcher (#debug only): a small "!" button. One tap freezes the last five seconds
 * of frame times, the device and the game state into a short code to copy and paste back.
 */
export function mountGlitchButton(makeCode: () => string): void {
  const btn = document.createElement('button');
  btn.id = 'glitch';
  btn.textContent = '!';
  btn.setAttribute('aria-label', 'Copy a glitch report');
  btn.style.cssText =
    'position:fixed;right:calc(8px + env(safe-area-inset-right));top:calc(48px + env(safe-area-inset-top));z-index:20;width:34px;height:34px;border-radius:17px;border:2px solid #ffd24a;background:rgba(40,10,0,.8);color:#ffd24a;font:700 18px/1 ui-monospace,Menlo,monospace;touch-action:manipulation';
  const stop = (e: Event): void => e.stopPropagation();
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click']) btn.addEventListener(ev, stop, { passive: true });
  btn.addEventListener('click', () => show(makeCode()));
  document.body.appendChild(btn);
}

function show(code: string): void {
  document.getElementById('glitch-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'glitch-sheet';
  sheet.style.cssText =
    'position:fixed;left:8px;right:8px;top:calc(90px + env(safe-area-inset-top));z-index:21;background:#1a0802;border:2px solid #ffd24a;border-radius:8px;padding:10px;color:#ffe9a0;font:12px/1.4 ui-monospace,Menlo,monospace';
  const ta = document.createElement('textarea');
  ta.id = 'glitch-code';
  ta.readOnly = true;
  ta.value = code;
  ta.style.cssText = 'width:100%;height:120px;box-sizing:border-box;background:#000;color:#ffe9a0;border:1px solid #6a4a10;font:10px/1.3 ui-monospace,Menlo,monospace;word-break:break-all';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;margin-top:8px';
  const copy = document.createElement('button');
  copy.textContent = 'COPY';
  const close = document.createElement('button');
  close.textContent = 'CLOSE';
  for (const b of [copy, close]) b.style.cssText = 'flex:1;padding:10px;background:#ffb020;color:#1a0802;border:0;border-radius:6px;font:700 14px ui-monospace,Menlo,monospace';
  copy.addEventListener('click', () => {
    ta.select();
    const done = (): void => void (copy.textContent = 'COPIED');
    navigator.clipboard?.writeText(code).then(done, () => (document.execCommand('copy'), done()));
    if (!navigator.clipboard) (document.execCommand('copy'), done());
  });
  close.addEventListener('click', () => sheet.remove());
  const p = document.createElement('div');
  p.textContent = `Glitch report: last 5 s of frames, device, quality and game state (${code.length} chars). Copy and paste it into the chat.`;
  row.append(copy, close);
  sheet.append(p, ta, row);
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click']) sheet.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  document.body.appendChild(sheet);
}
