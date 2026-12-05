"""Convert the building PNG textures to WebP at full resolution. Requires Pillow. Safe to rerun.

Run after either generate-*-textures.mjs script, which write PNGs.
"""
from pathlib import Path

from PIL import Image

FOLDER = Path(__file__).resolve().parents[1] / "client/public/textures/buildings"

before = after = count = 0
for source in sorted(FOLDER.glob("*.png")):
    image = Image.open(source)
    alpha = image.mode == "P" or "A" in image.getbands()
    image = image.convert("RGBA" if alpha else "RGB")
    target = source.with_suffix(".webp")
    image.save(target, "WEBP", quality=82, method=6, use_sharp_yuv=True, exact=True)
    before += source.stat().st_size
    after += target.stat().st_size
    count += 1
    source.unlink()
print(f"converted {count} textures, {before / 1e6:.1f} -> {after / 1e6:.1f} MB")
