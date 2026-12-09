/**
 * Feel Lab (`?feel`): DOM sliders for steering and speed, live while you race. Values persist in
 * localStorage; "reset" restores the defaults.
 */
import { DEFAULT_FEEL, FEEL_RANGES, saveFeel, type Feel } from '../sim/feel';

export function mountFeelLab(feel: Feel): void {
  const box = document.createElement('div');
  box.id = 'feel-lab';
  box.style.cssText =
    'position:fixed;left:6px;top:40px;z-index:20;background:rgba(20,8,4,.82);color:#ffe8b0;font:11px/1.3 monospace;padding:6px 8px;border:1px solid #a84400;border-radius:6px;max-width:230px;touch-action:none;user-select:none';
  const head = document.createElement('div');
  head.textContent = 'FEEL LAB ▾';
  head.style.cssText = 'cursor:pointer;font-weight:bold;margin-bottom:4px';
  const body = document.createElement('div');
  head.onclick = () => {
    const hidden = body.style.display === 'none';
    body.style.display = hidden ? '' : 'none';
    head.textContent = hidden ? 'FEEL LAB ▾' : 'FEEL LAB ▸';
  };
  box.append(head, body);
  const inputs: [keyof Feel, HTMLInputElement, HTMLSpanElement][] = [];
  for (const key of Object.keys(FEEL_RANGES) as (keyof Feel)[]) {
    const [min, max, step] = FEEL_RANGES[key];
    const row = document.createElement('label');
    row.style.cssText = 'display:block;margin:2px 0';
    const name = document.createElement('span');
    name.textContent = key;
    const val = document.createElement('span');
    val.style.cssText = 'float:right';
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(feel[key]);
    inp.style.cssText = 'width:100%;display:block';
    val.textContent = String(feel[key]);
    inp.oninput = () => {
      feel[key] = Number(inp.value);
      val.textContent = inp.value;
      saveFeel(feel);
    };
    // sliders must not steer the bee underneath
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove']) inp.addEventListener(ev, (e) => e.stopPropagation());
    row.append(name, val, inp);
    body.append(row);
    inputs.push([key, inp, val]);
  }
  const reset = document.createElement('button');
  reset.textContent = 'reset';
  reset.onclick = () => {
    Object.assign(feel, DEFAULT_FEEL);
    saveFeel(feel);
    for (const [k, inp, val] of inputs) {
      inp.value = String(feel[k]);
      val.textContent = String(feel[k]);
    }
  };
  body.append(reset);
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.append(box);
}
