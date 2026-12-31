"""Takes real people's and countries' marks off the Rocketbox uniforms.

The police officer comes with a national flag and a national police emblem on the sleeves:
`city_police` puts a badge of the game's own in their place. build-workers.py runs it on
every police.glb it bakes. To run it on the one there is:

  Blender -b --python-exit-code 1 --python scripts/uniforms.py

`heal` is also what build-outfits.py takes the name off the player's fire coat with.
Sheets are float rows from the top, as wide as they are high; places are in 1024ths.
"""
import json
import pathlib
import struct
import tempfile

import bpy
import numpy as np

POLICE = pathlib.Path(__file__).resolve().parent.parent / 'client/public/models/workers/police.glb'
# On each sleeve: the old mark's box, where clean cloth like it lies from there, and the new badge's middle.
SLEEVES = [((112, 509, 186, 563), (0, 56), (149, 537)), ((836, 505, 906, 575), (0, 72), (871, 540))]
BADGE = 62  # Across.
GOLD, NAVY, SILVER = (0.72, 0.56, 0.22), (0.06, 0.10, 0.24), (0.74, 0.77, 0.80)


def across(patch):
    """A patch filled in from its own edges."""
    h, w = patch.shape[:2]
    # Edges evened out, or each thread of them would be drawn right across.
    even = lambda edge: np.stack([np.convolve(np.pad(edge[:, c], 6, 'edge'), np.ones(13) / 13, 'valid') for c in range(edge.shape[1])], axis=1)
    top, foot, left, right = even(patch[0]), even(patch[-1]), even(patch[:, 0]), even(patch[:, -1])
    u, v = np.linspace(0, 1, w)[None, :, None], np.linspace(0, 1, h)[:, None, None]
    sides = left[:, None] * (1 - u) + right[:, None] * u
    ends = top[None] * (1 - v) + foot[None] * v
    corners = (top[0] * (1 - u) + top[-1] * u) * (1 - v) + (foot[0] * (1 - u) + foot[-1] * u) * v
    return sides + ends - corners


def heal(sheet, box, cloth=None):
    """Fills a box in from its edges, with the weave of the cloth `cloth` (dx, dy) away; in place."""
    k = len(sheet) / 1024
    x0, y0, x1, y1 = (round(n * k) for n in box)
    fill = across(sheet[y0:y1, x0:x1])
    if cloth:
        dx, dy = (round(n * k) for n in cloth)
        weave = sheet[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
        fill = fill + weave - across(weave)
    sheet[y0:y1, x0:x1] = np.clip(fill, 0, 1)


def badge(size, finer=6):
    """A shield with a star over a skyline: colour, how much of each pixel it covers, and its relief."""
    n = size * finer
    x, y = np.meshgrid((np.arange(n) + 0.5) / n * 2 - 1, (np.arange(n) + 0.5) / n * 2 - 1)

    def shield(s):
        px, py = x / s, y / s
        side = np.where(py < 0, 0.80, 0.80 * np.sqrt(np.clip(1 - (py / 0.98) ** 2, 0, 1)) ** 0.9)
        return (np.abs(px) < side) & (py > -0.86 - 0.10 * np.cos(np.clip(px / 0.8, -1, 1) * np.pi * 2) + 0.06)

    whole, field = shield(1), shield(0.84)
    colour = np.zeros((n, n, 3))
    colour[whole] = GOLD
    colour[field] = NAVY
    angle = np.arctan2(x, -(y + 0.36))
    turn = np.abs((angle + np.pi / 5) % (2 * np.pi / 5) - np.pi / 5)
    # Five points: the edge from a tip at .3 to a notch at .12.
    tip, notch = np.array([0.30, 0]), 0.12 * np.array([np.cos(np.pi / 5), np.sin(np.pi / 5)])
    r = np.hypot(x, y + 0.36)
    ax, ay = r * np.cos(turn), r * np.sin(turn)
    star = (notch[0] - tip[0]) * (ay - tip[1]) - (notch[1] - tip[1]) * (ax - tip[0]) > 0
    colour[star & field] = GOLD
    towers = np.zeros((n, n), bool)
    for left, right, top in ((-0.52, -0.30, 0.20), (-0.27, -0.06, 0.04), (-0.03, 0.20, 0.13), (0.23, 0.50, 0.26)):
        towers |= (x > left) & (x < right) & (y > top)
    colour[towers & field & (y < 0.62)] = SILVER
    small = lambda a: a.reshape(size, finer, size, finer, -1).mean(axis=(1, 3))
    cover = small(whole.astype(float))
    raised = small(whole * 1.0 + (whole & ~field) * 0.5 + ((star | towers) & field) * 0.4)[..., 0]
    return small(colour * whole[..., None]) / np.maximum(cover, 1e-6), cover, raised


def city_police(colour, relief):
    """The officer's sleeves with the city's badge, on the colour sheet and the normal map; in place."""
    for box, cloth, (cx, cy) in SLEEVES:
        for sheet in (colour, relief):
            heal(sheet, box, cloth)
        for sheet in (colour, relief):
            k = len(sheet) / 1024
            size = round(BADGE * k)
            x, y = round(cx * k) - size // 2, round(cy * k) - size // 2
            paint, cover, raised = badge(size)
            spot = sheet[y:y + size, x:x + size]
            if sheet is colour:
                # It lies in the folds of the sleeve.
                light = spot.mean(axis=2, keepdims=True)
                spot += (np.clip(paint * (0.6 + 0.4 * light / light.mean()), 0, 1) - spot) * cover
            else:
                down, right = np.gradient(raised)
                spot[..., 0] = np.clip(spot[..., 0] - right * 0.35, 0, 1)
                spot[..., 1] = np.clip(spot[..., 1] + down * 0.35, 0, 1)


def read_picture(data, suffix='.jpg'):
    with tempfile.TemporaryDirectory() as folder:
        path = pathlib.Path(folder) / f'sheet{suffix}'
        path.write_bytes(data)
        image = bpy.data.images.load(str(path))
        pixels = np.empty(len(image.pixels), 'f4')
        image.pixels.foreach_get(pixels)
        w, h = image.size
        return pixels.reshape(h, w, image.channels)[::-1, :, :3].copy()


def write_picture(rgb):
    h, w = rgb.shape[:2]
    image = bpy.data.images.new('sheet', w, h)
    image.pixels.foreach_set(np.dstack([rgb, np.ones((h, w), 'f4')])[::-1].astype('f4').ravel())
    with tempfile.TemporaryDirectory() as folder:
        path = pathlib.Path(folder) / 'sheet.jpg'
        image.filepath_raw, image.file_format = str(path), 'JPEG'
        image.save(quality=92)
        return path.read_bytes()


def badge_police(path):
    """Repaints a baked police.glb, once; everything in it but the two pictures stays as it is."""
    data = path.read_bytes()
    n = struct.unpack('<I', data[12:16])[0]
    doc, blob = json.loads(data[20:20 + n]), data[28 + n:]
    marks = doc['asset'].setdefault('extras', {})
    if marks.get('badge') == 'city':
        print(f'{path.name} has the city badge already')
        return
    body = next(m for m in doc['materials'] if m['name'] == 'body')
    pictures = [doc['images'][doc['textures'][t['index']]['source']] for t in (body['pbrMetallicRoughness']['baseColorTexture'], body['normalTexture'])]
    assert all(p['mimeType'] == 'image/jpeg' for p in pictures)
    views = doc['bufferViews']
    chunk = lambda v: blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
    sheets = [read_picture(chunk(views[p['bufferView']])) for p in pictures]
    city_police(*sheets)
    fresh = {p['bufferView']: write_picture(s) for p, s in zip(pictures, sheets)}
    out = bytearray()
    for i, v in enumerate(views):
        part = fresh.get(i, None) or chunk(v)
        out.extend(b'\0' * (-len(out) % 4))
        v['byteOffset'], v['byteLength'] = len(out), len(part)
        out.extend(part)
    out.extend(b'\0' * (-len(out) % 4))
    doc['buffers'][0]['byteLength'] = len(out)
    marks['badge'] = 'city'
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(out)) + struct.pack('<I4s', len(text), b'JSON') + text
                     + struct.pack('<I4s', len(out), b'BIN\0') + out)
    print(f'{path.name}: city badge, {path.stat().st_size:,} bytes')


if __name__ == '__main__':
    badge_police(POLICE)
