"""Refresh the bundled 50 m elevation grids and the globe texture. Requires Pillow.

    python3 scripts/sample-earth-sites.py            # elevation grids for every site in sites.ts
    python3 scripts/sample-earth-sites.py --add      # only the sites that have no elevation grid yet
    python3 scripts/sample-earth-sites.py --globe    # also client/public/textures/earth.jpg
    python3 scripts/sample-earth-sites.py --regions [site-id ...]
        # client/public/terrain/<site>.bin: the 5x5 tiles around each site (all sites if none named)

Sites are read from shared/src/terrain/sites.ts. Grids are stored as base64 zig-zag varint
deltas (row-major, north to south) to keep the bundle small. Region files hold the same
encoding as raw bytes; their centre tile is copied from the bundled grid so the two agree.
"""
import base64
import io
from concurrent.futures import ThreadPoolExecutor
import math
import re
import subprocess
import sys
from functools import cache
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SIZE = 64
CELL_METRES = 50
ZOOM = 13
REGION_RADIUS = 2  # Keep in step with shared/src/terrain/regions.ts.
REGION_SIZE = SIZE * (2 * REGION_RADIUS + 1)
REGION_ORIGIN = -SIZE * REGION_RADIUS
SITE_PATTERN = re.compile(r"\{ id: '([^']+)'.*?latitude: (-?[\d.]+), longitude: (-?[\d.]+)(, coast: true)?")


@cache
def tile(zoom, x, y):
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png"
    return Image.open(io.BytesIO(subprocess.check_output(["curl", "-fsSL", "--retry", "3", url]))).convert("RGB")


def decode(rgb):
    r, g, b = rgb
    return r * 256 + g + b / 256 - 32768


def pixel(latitude, longitude, x, z):
    """Global pixel at zoom ZOOM of cell (x, z), counted from the home tile's north-west corner."""
    scale = 256 * 2**ZOOM
    radians = math.radians(latitude)
    pixels_per_metre = scale / (40075016.686 * math.cos(radians))
    px = int(scale * (longitude + 180) / 360 + (x + 0.5 - SIZE / 2) * CELL_METRES * pixels_per_metre)
    py = int(scale * (1 - math.asinh(math.tan(radians)) / math.pi) / 2 + (z + 0.5 - SIZE / 2) * CELL_METRES * pixels_per_metre)
    return px, py


def sample(latitude, longitude, x, z):
    px, py = pixel(latitude, longitude, x, z)
    return round(decode(tile(ZOOM, px // 256, py // 256).getpixel((px % 256, py % 256))))


def prefetch(latitude, longitude, x0, z0, size):
    """Download every source tile a grid touches, in parallel, before sampling it cell by cell."""
    corners = [pixel(latitude, longitude, x, z) for x in (x0, x0 + size - 1) for z in (z0, z0 + size - 1)]
    xs = range(min(px for px, _ in corners) // 256, max(px for px, _ in corners) // 256 + 1)
    ys = range(min(py for _, py in corners) // 256, max(py for _, py in corners) // 256 + 1)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda xy: tile(ZOOM, *xy), [(tx, ty) for tx in xs for ty in ys]))


def encode(values):
    return base64.b64encode(encode_bytes(values)).decode()


def encode_bytes(values):
    out = bytearray()
    previous = 0
    for value in values:
        delta = value - previous
        previous = value
        zigzag = (delta << 1) ^ (delta >> 31)
        zigzag &= 0xFFFFFFFF
        while zigzag >= 0x80:
            out.append((zigzag & 0x7F) | 0x80)
            zigzag >>= 7
        out.append(zigzag)
    return bytes(out)


def decode_bytes(data, count):
    values, previous, offset = [], 0, 0
    for _ in range(count):
        value = shift = 0
        while True:
            byte = data[offset]
            offset += 1
            value |= (byte & 0x7F) << shift
            shift += 7
            if not byte & 0x80:
                break
        previous += (value >> 1) ^ -(value & 1)
        values.append(previous)
    return values


def stats(values, coast, size=SIZE):
    grid = [values[z * size:(z + 1) * size] for z in range(size)]
    h = (lambda v: max(0, v)) if coast else (lambda v: v)
    at = lambda x, z: h(grid[max(0, min(size - 1, z))][max(0, min(size - 1, x))])
    water = steep = 0
    for z in range(size):
        for x in range(size):
            if coast and grid[z][x] <= 0:
                water += 1
            elif math.hypot((at(x + 1, z) - at(x - 1, z)) / 100, (at(x, z + 1) - at(x, z - 1)) / 100) > 0.4:
                steep += 1
    n = size * size
    return f"{min(values)}..{max(values)} m, water {100 * water // n}%, steep {100 * steep // n}%, buildable {100 * (n - water - steep) // n}%"


def sites():
    text = (ROOT / "shared/src/terrain/sites.ts").read_text()
    return [(m[1], float(m[2]), float(m[3]), bool(m[4])) for m in SITE_PATTERN.finditer(text)]


def remove_towers(values, size):
    """Level the false towers in the source's high Arctic data: hundreds of metres tall on a narrow foot, even at sea."""
    foot, tall, widest = 120, 300, 300  # Metres, metres, and cells above the foot; real mountains are far wider.
    around = lambda i: [j for j, ok in ((i - 1, i % size), (i + 1, (i + 1) % size), (i - size, i >= size), (i + size, i < size * (size - 1))) if ok]
    seen, false = set(), set()
    for start in range(size * size):
        if values[start] <= foot or start in seen:
            continue
        seen.add(start)
        cells = [start]
        for i in cells:
            for j in around(i):
                if values[j] > foot and j not in seen:
                    seen.add(j)
                    cells.append(j)
        # One cut off by the edge may be the end of a mountain.
        edge = any(i % size in (0, size - 1) or i // size in (0, size - 1) for i in cells)
        if not edge and (len(cells) < 20 or len(cells) < widest and max(values[i] for i in cells) > tall):
            false.update(cells)
    for _ in range(3):  # and the skirts below the foot
        false.update([j for i in false for j in around(i)])
    # Filled in from the rim, as a sheet stretched over the hole.
    level = {i: 0.0 for i in false}
    for _ in range(400):
        for i in level:
            near = [level.get(j, values[j]) for j in around(i)]
            level[i] = sum(near) / len(near)
    for i, value in level.items():
        values[i] = round(value)


@cache
def arctic_region(lat, lon, coast):
    values = raw_grid(lat, lon, coast, REGION_ORIGIN, REGION_ORIGIN, REGION_SIZE)
    remove_towers(values, REGION_SIZE)
    return values


def sample_grid(lat, lon, coast, x0, z0, size):
    if abs(lat) < 75:
        return raw_grid(lat, lon, coast, x0, z0, size)
    # Cut from the whole region, so that a tower across a tile's edge goes from both sides.
    region, dx, dz = arctic_region(lat, lon, coast), x0 - REGION_ORIGIN, z0 - REGION_ORIGIN
    return [region[(dz + z) * REGION_SIZE + dx + x] for z in range(size) for x in range(size)]


def raw_grid(lat, lon, coast, x0, z0, size):
    prefetch(lat, lon, x0, z0, size)
    values = [sample(lat, lon, x, z) for z in range(z0, z0 + size) for x in range(x0, x0 + size)]
    if not coast:  # Inland tiles occasionally carry deep no-data spikes; reuse the previous cell.
        for i, value in enumerate(values):
            if value < -100:
                values[i] = values[i - 1] if i else sorted(values)[len(values) // 2]
    return values


def write_elevations(add=False):
    kept = dict(re.findall(r"'([^']+)': '([^']+)'", (ROOT / "shared/src/terrain/elevations.ts").read_text())) if add else {}
    output = ["// Generated by scripts/sample-earth-sites.py. Base64 zig-zag varint deltas, rows north to south, metres.",
              "export const elevations = {"]
    for key, lat, lon, coast in sites():
        if key in kept:
            output.append(f"  '{key}': '{kept[key]}',")
            continue
        values = sample_grid(lat, lon, coast, 0, 0, SIZE)
        print(f"{key:24} {stats(values, coast)}", flush=True)
        output.append(f"  '{key}': '{encode(values)}',")
    output.append("} as const;")
    (ROOT / "shared/src/terrain/elevations.ts").write_text("\n".join(output) + "\n")


def bundled_elevations():
    text = (ROOT / "shared/src/terrain/elevations.ts").read_text()
    return {m[1]: decode_bytes(base64.b64decode(m[2]), SIZE * SIZE) for m in re.finditer(r"'([^']+)': '([^']+)'", text)}


def write_regions(only):
    """One file per site: the region's grid, with the home tile copied in from the bundled grid."""
    bundled = bundled_elevations()
    out_dir = ROOT / "client/public/terrain"
    out_dir.mkdir(parents=True, exist_ok=True)
    chosen = [site for site in sites() if not only or site[0] in only]
    missing = set(only) - {site[0] for site in chosen}
    if missing:
        sys.exit(f"unknown site ids: {', '.join(sorted(missing))}")
    for key, lat, lon, coast in chosen:
        if key not in bundled:
            sys.exit(f"{key} has no bundled grid; run without --regions first")
        values = sample_grid(lat, lon, coast, REGION_ORIGIN, REGION_ORIGIN, REGION_SIZE)
        home = bundled[key]
        drift = 0  # Home cells whose fresh sample differs from the bundled one: should be ~0.
        for z in range(SIZE):
            row = (z - REGION_ORIGIN) * REGION_SIZE - REGION_ORIGIN
            drift += sum(a != b for a, b in zip(values[row:row + SIZE], home[z * SIZE:(z + 1) * SIZE]))
            values[row:row + SIZE] = home[z * SIZE:(z + 1) * SIZE]
        data = encode_bytes(values)
        (out_dir / f"{key}.bin").write_bytes(data)
        print(f"{key:24} {len(data) // 1024:4} KB  home drift {drift:4}  {stats(values, coast, REGION_SIZE)}", flush=True)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def ramp(stops, value):
    for (v0, c0), (v1, c1) in zip(stops, stops[1:]):
        if value <= v1:
            return lerp(c0, c1, max(0.0, min(1.0, (value - v0) / (v1 - v0))))
    return stops[-1][1]


OCEAN = [(-8000, (10, 26, 52)), (-3000, (18, 48, 86)), (-200, (34, 82, 124)), (0, (58, 116, 150))]
LAND = [(0, (86, 120, 70)), (300, (110, 136, 80)), (1000, (150, 142, 96)), (2200, (132, 108, 84)), (3600, (196, 190, 182)), (5000, (240, 240, 240))]


def write_globe(width=2048, height=1024):
    zoom = 3
    tiles = 2**zoom
    mercator = Image.new("RGB", (256 * tiles, 256 * tiles))
    for ty in range(tiles):
        for tx in range(tiles):
            mercator.paste(tile(zoom, tx, ty), (256 * tx, 256 * ty))
    span = 256 * tiles
    pixels = mercator.load()
    elevation = [[0.0] * width for _ in range(height)]
    for y in range(height):
        lat = 90 - (y + 0.5) * 180 / height
        clamped = max(-85.0, min(85.0, lat))
        my = int(span * (1 - math.asinh(math.tan(math.radians(clamped))) / math.pi) / 2)
        for x in range(width):
            mx = int((x + 0.5) * span / width) % span
            elevation[y][x] = decode(pixels[mx, min(span - 1, my)])
    out = Image.new("RGB", (width, height))
    target = out.load()
    for y in range(height):
        lat = 90 - (y + 0.5) * 180 / height
        polar = max(0.0, min(1.0, (abs(lat) - 62) / 14))
        for x in range(width):
            e = elevation[y][x]
            if e <= 0:
                color = ramp(OCEAN, e)
                if abs(lat) > 78:
                    color = lerp(color, (214, 226, 234), min(1.0, (abs(lat) - 78) / 4))
            else:
                dx = elevation[y][(x + 1) % width] - elevation[y][x - 1]
                dy = elevation[min(height - 1, y + 1)][x] - elevation[max(0, y - 1)][x]
                shade = max(0.7, min(1.25, 1 + (dy - dx) / 3000))
                color = tuple(min(255, round(c * shade)) for c in ramp(LAND, e))
                color = lerp(color, (232, 236, 240), polar)
            target[x, y] = color
    path = ROOT / "client/public/textures/earth.jpg"
    out.save(path, quality=84, optimize=True, progressive=True)
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    if "--regions" in sys.argv:
        write_regions([arg for arg in sys.argv[1:] if not arg.startswith("--")])
    else:
        write_elevations(add="--add" in sys.argv)
        if "--globe" in sys.argv:
            write_globe()
