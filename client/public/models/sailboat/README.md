# CityZen sailboat

- `sailboat.pipe`: editable Bob source, in metres and Z-up, at 12 m to a city cell.
- `sailboat.glb`: seven meshes with flat PBR materials, 2,024 triangles, no textures. In cells and Y-up, bow toward +X, waterline at Y=0.

0.664 cells long, 0.204 wide, 0.67 tall. `client/src/world/Sailboat.ts` loads it. It tints the `hull` material and swaps `portlight` for the shared night-lit window material, so keep those two names.

Regenerate from this directory:

```sh
bob eval sailboat.pipe -q --set UNIT=1/12 --scene --out sailboat.glb
```
