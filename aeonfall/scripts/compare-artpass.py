# Side-by-side before/after images for docs/screenshots/art-pass (run after shots-artpass.cjs before|after).
import os, sys
from PIL import Image, ImageDraw, ImageFont
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "screenshots", "art-pass")
SHOTS = ["overview-day", "city-day", "dunes-day", "dunes-dusk", "city-night", "dunes-night", "city-winter", "overview-winter"]
try:
    FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 28)
except Exception:
    FONT = ImageFont.load_default()
BG = (16, 12, 24)

def pair(view, shot, scale):
    a = Image.open(f"{D}/before-{view}-{shot}.png").convert("RGB")
    b = Image.open(f"{D}/after-{view}-{shot}.png").convert("RGB")
    w, h = int(a.width * scale), int(a.height * scale)
    a, b = a.resize((w, h), Image.LANCZOS), b.resize((w, h), Image.LANCZOS)
    gap, top = 16, 48
    out = Image.new("RGB", (w * 2 + gap * 3, h + top + gap), BG)
    d = ImageDraw.Draw(out)
    out.paste(a, (gap, top)); out.paste(b, (w + gap * 2, top))
    d.text((gap, 10), f"BEFORE  {view} {shot}", fill=(255, 154, 138), font=FONT)
    d.text((w + gap * 2, 10), f"AFTER  {view} {shot}", fill=(168, 232, 160), font=FONT)
    return out

for view, scale in (("phone", 0.4), ("desktop", 0.75)):
    for s in SHOTS:
        if os.path.exists(f"{D}/before-{view}-{s}.png") and os.path.exists(f"{D}/after-{view}-{s}.png"):
            pair(view, s, scale).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(f"{D}/compare-{view}-{s}.png", optimize=True)
# Summary: phone city by day, night and winter, same zoom (rows: before / after).
cols = ["city-day", "city-night", "city-winter", "dunes-day"]
ims = [[Image.open(f"{D}/{lab}-phone-{c}.png").convert("RGB") for c in cols] for lab in ("before", "after")]
sc = 0.36
w, h = int(ims[0][0].width * sc), int(ims[0][0].height * sc)
gap, left, top = 12, 150, 44
out = Image.new("RGB", (left + (w + gap) * len(cols), top + (h + gap) * 2), BG)
d = ImageDraw.Draw(out)
for j, c in enumerate(cols):
    d.text((left + j * (w + gap), 8), c, fill=(242, 201, 76), font=FONT)
for i, lab in enumerate(("BEFORE", "AFTER")):
    d.text((12, top + i * (h + gap) + h // 2), lab, fill=(255, 154, 138) if i == 0 else (168, 232, 160), font=FONT)
    for j in range(len(cols)):
        out.paste(ims[i][j].resize((w, h), Image.LANCZOS), (left + j * (w + gap), top + i * (h + gap)))
out.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(f"{D}/compare-phone-summary.png", optimize=True)
print("ok")
