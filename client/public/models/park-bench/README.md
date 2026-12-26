# CityZen park bench

Original procedural asset authored for CityZen using Forma 0.4.4. No downloaded geometry or textures.

- `park-bench.forma`: editable parametric source, in metres and Z-up.
- `park-bench.glb`: all 14 named parts in one Y-up scene, front toward +Z.
- `preview.png`: Forma's four-view render of the complete scene.
- `validation.json`: measurements and triangle count from the exported GLB, loaded with Three.js GLTFLoader.

The bench is 1.8 m wide, 0.6 m deep and approximately 0.882 m high. Its base is at Y=0 and its horizontal bounds are centred on the origin. Five seat slats and three reclined back slats use two warm wood PBR colours; the supporting frame uses dark metal. The asset contains **836 triangles**, three materials, and no textures.

From the repository root, regenerate and validate with:

```sh
npm run models:park-bench
```

Forma is pinned as a development dependency; it is not imported into the game. The build uses Forma's scene API because the 0.4.4 CLI's `--render` renders only the last part even when `--scene` is supplied. The API exports and renders every named part together. Validation checks strict solid invariants, exported part count, actual triangles, materials, dimensions and grounding before writing outputs.

The game now uses `../street-bench/` instead; this asset is kept for reference. `client/src/world/ParkBenches.ts` used to load this GLB using the existing lazy GLTFLoader pattern, merges parts by material, and instances the three resulting batches at existing park/shop bench placements. Real-metre geometry scales to the previous 0.12-cell bench width and rests at `WALK_Y`; local +Z faces the road. Procedural benches remain visible until loading succeeds and after a failed load.
