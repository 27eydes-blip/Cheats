"""Glitch analyser for scripts/frames.mjs captures: python3 scripts/glitch.py <capture dir> [label]

Per frame t (timestamp t/60 s) it measures:
  flicker  share of pixels that change at t and change back at t+1 (A-B-A): flicker, shimmer, crawl
  pop      frame difference spike against its +-10 frame neighbourhood: popping, snaps, hitches
  flash    whole-frame brightness jump that does not persist: flashes, wrong-colour frames
  zip      Zip's on-screen position wobbling back and forth (second difference changes sign by >= 1 px)
Prints summary numbers and the worst frames, and writes <dir>/flag_<metric>.png strips (t-1, t, t+1).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

d = Path(sys.argv[1])
label = sys.argv[2] if len(sys.argv) > 2 else d.name
files = sorted(d.glob('[0-9]*.png'))
tele = json.loads((d / 'tele.json').read_text()) if (d / 'tele.json').exists() else []
load = lambda f: np.asarray(Image.open(f).convert('RGB'), dtype=np.int16)
n = len(files)
F0 = load(files[0])
H, W, _ = F0.shape
# the HUD band (top ~14% and bottom ~22%) is analysed apart from the world
hud = np.zeros((H, W), bool)
hud[: int(H * 0.14)] = True
hud[int(H * 0.78):] = True

diff = np.zeros(n)
flick = np.zeros(n)
flick_hud = np.zeros(n)
lum = np.zeros(n)
win = [None, F0, load(files[1]) if n > 1 else F0]
for t in range(n):
    win = [win[1], win[2], load(files[t + 1]) if t + 1 < n else win[2]]
    a, b, c = win
    lum[t] = b.mean()
    if t > 0:
        diff[t] = np.abs(b - a).sum(2).mean()
    if 0 < t < n - 1:
        back = np.abs(a - c).sum(2) < 24
        out = (np.abs(b - a).sum(2) > 90) & (np.abs(b - c).sum(2) > 90)
        m = back & out
        flick[t] = m[~hud].mean() * 100
        flick_hud[t] = m[hud].mean() * 100

pop = np.zeros(n)
for t in range(1, n):
    lo, hi = max(1, t - 10), min(n, t + 11)
    nb = np.median(diff[lo:hi])
    pop[t] = diff[t] / max(nb, 1.0)

flash = np.zeros(n)
for t in range(1, n - 1):
    # a one-frame brightness spike: up then back down (or down then up), not a steady ramp
    up, down = lum[t] - lum[t - 1], lum[t] - lum[t + 1]
    if up * down > 0:
        flash[t] = min(abs(up), abs(down))

zj = []
if tele:
    zx = np.array([x['zipX'] for x in tele])
    zy = np.array([x['zipY'] for x in tele])
    for t in range(2, len(zx) - 1):
        for arr, ax in ((zx, 'x'), (zy, 'y')):
            d1 = arr[t] - arr[t - 1]
            d2 = arr[t + 1] - arr[t]
            if abs(d1) >= 1 and abs(d2) >= 1 and np.sign(d1) != np.sign(d2) and abs(arr[t + 1] - arr[t - 1]) < 0.6:
                zj.append((t, ax, d1, d2))


def ts(t):
    return f'{t / 60:6.2f}s (f{t})'


def strip(name, idx):
    if not idx:
        return
    rows = []
    for t in idx[:6]:
        tr = [load(files[max(0, t - 1)]), load(files[t]), load(files[min(n - 1, t + 1)])]
        rows.append(np.concatenate([np.pad(x, ((2, 2), (2, 2), (0, 0)), constant_values=30) for x in tr], 1))
    im = np.concatenate(rows, 0).clip(0, 255).astype(np.uint8)
    Image.fromarray(im).resize((im.shape[1] * 2, im.shape[0] * 2), Image.NEAREST).save(d / f'flag_{name}.png')


print(f'== {label}: {n} frames ({n / 60:.1f} s) ==')
print(f'flicker world  mean {flick.mean():.3f}%  p95 {np.percentile(flick, 95):.3f}%  max {flick.max():.3f}%')
print(f'flicker hud    mean {flick_hud.mean():.3f}%  max {flick_hud.max():.3f}%')
print(f'pop ratio      p95 {np.percentile(pop[1:], 95):.2f}  max {pop.max():.2f}')
print(f'flash          max {flash.max():.2f}')
print(f'zip wobbles    {len(zj)}')
worst_f = [int(t) for t in np.argsort(-flick)[:8] if flick[t] > 0.5]
worst_h = [int(t) for t in np.argsort(-flick_hud)[:8] if flick_hud[t] > 0.05]
worst_p = [int(t) for t in np.argsort(-pop)[:8] if pop[t] > 2.5 and diff[t] > 4]
worst_l = [int(t) for t in np.argsort(-flash)[:8] if flash[t] > 3]
for name, idx, val in (('flicker', worst_f, flick), ('hudflicker', worst_h, flick_hud), ('pop', worst_p, pop), ('flash', worst_l, flash)):
    if idx:
        print(f'  {name:10s}', ', '.join(f'{ts(t)}={val[t]:.2f}' for t in sorted(idx)))
    strip(name, sorted(idx))
if zj:
    print('  zip wobble', ', '.join(f'{ts(t)} {ax} {d1:+.1f}/{d2:+.1f}' for t, ax, d1, d2 in zj[:12]))
json.dump({'label': label, 'n': n, 'flicker': flick.tolist(), 'flickHud': flick_hud.tolist(), 'pop': pop.tolist(), 'flash': flash.tolist(), 'zip': len(zj)}, open(d / 'metrics.json', 'w'))
