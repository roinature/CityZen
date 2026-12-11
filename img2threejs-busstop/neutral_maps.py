#!/usr/bin/env python3
"""Procedural stand-in maps for flat-paint materials (deterministic). Albedo = authored colour with subtle value
variation + streak/grime; roughness varies around the estimated base; normal+AO derive from a height field.
The photo-crop evidence stays untouched in pbr/."""
import json, math, random, struct, zlib
N = 128
def png(path, pix):
    raw = b"".join(b"\x00" + bytes(v for px in row for v in px) for row in pix)
    def chunk(t, data):
        c = struct.pack(">I", len(data)) + t + data
        return c + struct.pack(">I", zlib.crc32(t + data) & 0xffffffff)
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 2, 0, 0, 0))
                           + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))
def lattice(rng, n):
    g = [[rng.random() for _ in range(n)] for _ in range(n)]
    def f(u, v):
        x, y = u * n, v * n; x0, y0 = int(x) % n, int(y) % n; x1, y1 = (x0 + 1) % n, (y0 + 1) % n
        tx, ty = x - int(x), y - int(y); tx = tx*tx*(3-2*tx); ty = ty*ty*(3-2*ty)
        return (g[y0][x0]*(1-tx)+g[y0][x1]*tx)*(1-ty) + (g[y1][x0]*(1-tx)+g[y1][x1]*tx)*ty
    return f
def field(seed, kind):
    rng = random.Random(seed); lo, mid, hi = lattice(rng, 4), lattice(rng, 16), lattice(rng, 48)
    cols = [rng.random() for _ in range(N)]
    H = []
    for y in range(N):
        row = []
        for x in range(N):
            u, v = x / N, y / N
            h = 0.5*lo(u, v) + 0.3*mid(u, v) + 0.2*hi(u, v)
            if kind == "brushed": h = 0.25*lo(u, v) + 0.75*lattice(rng, 3)(u, 0.0) * 0 + 0.5*(cols[x]*0.3 + hi(u*0.2, v)*0.7)
            row.append(h)
        H.append(row)
    return H, cols
d = json.load(open("object-sculpt-spec.json"))
KIND = {"alu-bench": "brushed"}
STREAK = {"roof-teal": 0.10, "post-cream": 0.05, "bin-green": 0.04, "pavement": 0.0}
GRIME = {"post-cream": 0.22, "pavement": 0.0, "bin-green": 0.15}
for m in d["materials"]:
    mid = m["id"]
    if mid not in ("roof-teal","post-cream","alu-bench","pole-grey","sign-blue","bin-green","pavement"): continue
    h = m["albedo"]["dominant"].lstrip("#"); base = [int(h[i:i+2], 16) for i in (0, 2, 4)]
    rb = m["roughness"]["base"]; rv = m["roughness"].get("variation", 0.1)
    bump = max(0.002, float(m.get("bump", {}).get("amplitude", 0.01) or 0.01)) * 120
    H, cols = field(hash(mid) & 0xffff, KIND.get(mid, "grain"))
    alb, rou, nor, ao, hei = [], [], [], [], []
    for y in range(N):
        ra, rr, rn, rao, rh = [], [], [], [], []
        for x in range(N):
            hv = H[y][x]
            var = (hv - 0.5) * 0.14 + STREAK.get(mid, 0) * (cols[x] - 0.5) * 2 * (1 - y / N)
            grime = GRIME.get(mid, 0) * max(0.0, (y / N - 0.8) / 0.2)  # v increases downward; bottom band
            f = 1 + var - grime
            ra.append(tuple(max(0, min(255, int(c * f))) for c in base))
            r = max(0.05, min(1, rb + (hv - 0.5) * 2 * rv + grime * 0.3)); q = int(r * 255); rr.append((q, q, q))
            dx = (H[y][(x+1) % N] - H[y][(x-1) % N]) * bump; dy = (H[(y+1) % N][x] - H[(y-1) % N][x]) * bump
            nx, ny, nz = -dx, -dy, 1.0; l = math.sqrt(nx*nx+ny*ny+nz*nz)
            rn.append((int((nx/l*0.5+0.5)*255), int((ny/l*0.5+0.5)*255), int((nz/l*0.5+0.5)*255)))
            a = int(255 * (1 - 0.35 * max(0, 0.55 - hv) - grime * 0.8)); rao.append((a, a, a))
            g = int(hv * 255); rh.append((g, g, g))
        alb.append(ra); rou.append(rr); nor.append(rn); ao.append(rao); hei.append(rh)
    for suffix, pix in (("albedo", alb), ("roughness", rou), ("normal", nor), ("ao", ao), ("height", hei)):
        png(f"harness/{mid}_{suffix}.png", pix)
print("procedural maps written")
