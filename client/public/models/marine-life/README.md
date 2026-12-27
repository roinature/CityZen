# Marine Life 3D Models

Normalized low-poly marine wildlife GLBs used by CityZen's underwater & coastal wildlife system (`client/src/world/explore/MarineLife.ts`).

## Provenance & License
- **Source:** Quaternius — *Fish Pack* (Public Domain, **CC0 1.0 Universal**).
- **Species included:**
  - `clownfish.glb` (686 tris) — Orange & white reef clownfish (`Fish3.glb`)
  - `blue-angelfish.glb` (502 tris) — Vivid blue reef angelfish (`Fish2.glb`)
  - `golden-butterflyfish.glb` (502 tris) — Golden-yellow & amber reef butterflyfish (recolored `Fish2.glb`)
  - `coastal-mackerel.glb` (544 tris) — Sleek countershaded coastal mackerel (`Fish1.glb`)
  - `dolphin.glb` (440 tris) — Bottlenose dolphin (`Dolphin.glb`)
  - `shark.glb` (644 tris) — Great white shark (`Shark.glb`)

## Coordinate Convention
All GLBs are non-skinned static meshes normalized to:
- **Forward:** `+X` (snout at `+0.5`, tail tip at `-0.5`)
- **Up:** `+Y` (glTF Y-up, dorsal fin on `+Y`)
- **Size:** Centered at `(0, 0, 0)` with total body length `1.0` along `X`

Swimming tail/fluke undulation is applied smoothly on the GPU in `MarineLife.ts`.

## Rebuilding
```bash
blender -b --python scripts/build-marine-life.py -- /path/to/quaternius-fish-pack-glbs
```
