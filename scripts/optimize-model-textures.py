"""Cap oversized textures embedded in CityZen GLBs. Requires Pillow. Safe to rerun.

Opaque colour and metal/rough maps become JPEG; normal maps and images with alpha stay PNG.
Rerun after importing a fresh copy of any of these assets.
"""
import io
import json
import struct
from pathlib import Path

from PIL import Image

MODELS = Path(__file__).resolve().parents[1] / "client/public/models"
# model -> (largest side, image-name prefix to limit the cap to)
TARGETS = {
    "../../../dlc/modern-extras/models/canal-ward.glb": (512, "T_Meshy_"),  # small props: tree and vending machine
    "../../../dlc/modern-extras/models/crimson-relay.glb": (512, "T_Meshy_"),
    "police-car/police-car.glb": (1024, ""),
    "fire-truck/fire-truck.glb": (1024, ""),
}

# models whose opaque PNGs over 1 MB are also re-encoded as JPEG
JPEG_MODELS = {"canal-ward", "crimson-relay"}


def optimize(path, limit, prefix):
    data = path.read_bytes()
    json_length = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_length])
    binary = data[28 + json_length:]
    normals = {gltf["textures"][m["normalTexture"]["index"]]["source"]
               for m in gltf.get("materials", []) if "normalTexture" in m}
    chunks = [binary[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in gltf["bufferViews"]]
    resized = 0
    compressed = "EXT_meshopt_compression" in gltf.get("extensionsUsed", [])
    for index, entry in enumerate(gltf.get("images", [])):
        name = entry.get("name", "")
        if "bufferView" not in entry or not (name.startswith(prefix) or path.stem in JPEG_MODELS):
            continue
        image = Image.open(io.BytesIO(chunks[entry["bufferView"]]))
        shrink = name.startswith(prefix) and max(image.size) > limit
        large_png = (path.stem in JPEG_MODELS and entry["mimeType"] == "image/png"
                     and len(chunks[entry["bufferView"]]) > 1_000_000 and index not in normals)
        if not shrink and not large_png:
            continue
        if not shrink and image.mode in ("P", "RGBA", "LA") and image.convert("RGBA").getchannel("A").getextrema()[0] < 255:
            continue  # transparent: keep the original PNG
        if image.mode == "P":
            image = image.convert("RGBA")
        if image.mode not in ("RGB", "RGBA", "L", "LA"):
            raise ValueError(f"{path.name}: unsupported image mode {image.mode}")
        alpha = "A" in image.mode and image.getchannel("A").getextrema()[0] < 255
        image = image.convert("RGBA" if alpha else "RGB")
        if shrink:
            image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        if alpha or index in normals:
            image.save(output, "PNG", optimize=True)
            entry["mimeType"] = "image/png"
        else:
            image.save(output, "JPEG", quality=92 if large_png else 90, subsampling=0 if large_png else 2, optimize=True)
            entry["mimeType"] = "image/jpeg"
        chunks[entry["bufferView"]] = output.getvalue()
        resized += 1
    if not resized:
        print(f"{path.name}: textures already optimized")
        return
    if compressed:
        raise SystemExit(f"{path.name}: optimize textures before models:residential-geometry")
    packed = bytearray()
    for view, chunk in zip(gltf["bufferViews"], chunks):
        packed += bytes(-len(packed) % 4)
        view["byteOffset"], view["byteLength"] = len(packed), len(chunk)
        packed += chunk
    packed += bytes(-len(packed) % 4)
    gltf["buffers"][0]["byteLength"] = len(packed)
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    result = (struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(packed))
              + struct.pack("<II", len(text), 0x4E4F534A) + text
              + struct.pack("<II", len(packed), 0x004E4942) + packed)
    path.write_bytes(result)
    print(f"{path.name}: re-encoded {resized} textures, {len(data) / 1e6:.1f} -> {len(result) / 1e6:.1f} MB")


for name, (limit, prefix) in TARGETS.items():
    optimize(MODELS / name, limit, prefix)
