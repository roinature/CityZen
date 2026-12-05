from pathlib import Path
import sys

from PIL import Image


source = Path(sys.argv[1] if len(sys.argv) > 1 else "/Users/roibenhaim/Downloads/OC56_MelaleucaAlternifolia_OBJ")
output = Path(__file__).resolve().parents[1] / "client/public/models/tree/textures"
output.mkdir(parents=True, exist_ok=True)

for kind in [*(f"Leaf{i:02d}" for i in range(1, 8)), "Flower01", "Fruit01"]:
    diffuse = source / f"OC56_{kind}Front_dif_su.png"
    if not diffuse.exists():
        diffuse = source / f"OC56_{kind}_dif_su.png"
    image = Image.open(diffuse).convert("RGB")
    image.thumbnail((512, 512), Image.Resampling.LANCZOS)
    if kind.startswith("Leaf"):
        luminance = image.convert("L")
        image = Image.merge("RGB", (luminance, luminance, luminance))

    alpha_file = source / f"OC56_{kind}_alp_su.png"
    if alpha_file.exists():
        alpha = Image.open(alpha_file).convert("L").resize(image.size, Image.Resampling.LANCZOS)
    else:
        alpha = Image.new("L", image.size, 255)

    rgba = image.convert("RGBA")
    rgba.putalpha(alpha)
    rgba.save(output / f"{kind}.png", optimize=True)
