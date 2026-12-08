"""Upscale the 1x captures 6x (nearest) and build a 2x side-by-side contact sheet."""
import os
import sys
from PIL import Image, ImageDraw

out, names = sys.argv[1], sys.argv[2:]
tiles = []
for n in names:
    p = os.path.join(out, n + '.1x.png')
    im = Image.open(p).convert('RGB')
    im.resize((im.width * 6, im.height * 6), Image.NEAREST).save(os.path.join(out, n + '.png'), optimize=True)
    tiles.append((n, im))
    os.remove(p)
w, h = tiles[0][1].size
pad = 6
sheet = Image.new('RGB', (len(tiles) * (w * 2 + pad) + pad, h * 2 + pad * 2 + 14), (16, 12, 10))
d = ImageDraw.Draw(sheet)
for i, (n, im) in enumerate(tiles):
    x = pad + i * (w * 2 + pad)
    sheet.paste(im.resize((w * 2, h * 2), Image.NEAREST), (x, pad))
    d.text((x + 2, h * 2 + pad + 2), n, fill=(255, 220, 140))
sheet.save(os.path.join(out, 'sheet.png'), optimize=True)
print('sheet', sheet.size)
