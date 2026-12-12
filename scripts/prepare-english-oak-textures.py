"""Write the English Oak textures used by client/public/models/tree/english-oak.glb (requires Pillow).

Reads the images embedded in the supplied English Oak GLB: the bark color and normal maps are kept as they
are; the leaf color becomes grayscale (alpha kept) so CityZen can tint it from the city style's palette,
as it does the Melaleuca leaves. Roughness and occlusion maps are dropped.
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

source = Path(sys.argv[1] if len(sys.argv) > 1 else "/Users/roibenhaim/Downloads/english-oak-334.glb")
output = Path(__file__).resolve().parents[1] / "client/public/models/tree/textures"
output.mkdir(parents=True, exist_ok=True)

data = source.read_bytes()
json_length = struct.unpack_from("<I", data, 12)[0]
gltf = json.loads(data[20:20 + json_length])
binary = data[28 + json_length:]


def image(material_name: str, slot: str) -> Image.Image:
    material = next(m for m in gltf["materials"] if m["name"] == material_name)
    info = material["pbrMetallicRoughness"]["baseColorTexture"] if slot == "baseColor" else material[slot]
    view = gltf["bufferViews"][gltf["images"][gltf["textures"][info["index"]]["source"]]["bufferView"]]
    start = view.get("byteOffset", 0)
    return Image.open(io.BytesIO(binary[start:start + view["byteLength"]]))


image("bark", "baseColor").convert("RGB").save(output / "OakBark.png", optimize=True)
image("bark", "normalTexture").convert("RGB").save(output / "OakBarkNormal.png", optimize=True)

leaf = image("leaf", "baseColor").convert("RGBA")
gray = leaf.convert("L")
tinted = Image.merge("RGBA", (gray, gray, gray, leaf.getchannel("A")))
tinted.save(output / "OakLeaf.png", optimize=True)
print("english-oak textures written to", output)
