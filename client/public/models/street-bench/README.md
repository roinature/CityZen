# CityZen street bench

- `street-bench.pipe`: editable Bob source, in metres and Z-up.
- `street-bench.glb`: `frame` and `slats` meshes, two flat PBR materials, 692 triangles, no textures. Y-up, front toward +Z, base at Y=0.
- `preview.png`: Bob render (its procedural wood grain is not stored in the GLB).

1.8 m wide, 0.61 m deep, 0.89 m tall. `client/src/world/ParkBenches.ts` instances it at park and shop bench placements.

Regenerate from this directory:

```sh
bob eval street-bench.pipe -q --scene --out street-bench.glb
bob eval street-bench.pipe -q --render preview.png
```

Browser check, from the repository root with the client dev server running: `node scripts/check-park-bench.mjs`.
