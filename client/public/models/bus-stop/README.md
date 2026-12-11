# CityZen bus stop

A single-bay street bus shelter with a teal roof, cream frame, frosted frit-pattern glass, an aluminium slat bench, a grey stop pole with a blue plate and a green litter bin. Reconstructed from one reference photo with img2threejs (see `ATTRIBUTION.txt` for the photo credit and the CC BY-SA 4.0 terms that apply to the glass textures).

- `bus-stop.glb`: 27 named parts, **6,240 triangles**, ten materials (six flat PBR, four transparent glass with a small embedded JPEG each), 434 KB.
- `preview.png`, `preview-side.png`: renders of the GLB itself through three's `GLTFLoader`.
- `validation.json`: measurements read back from the exported GLB.

The shelter is 4.39 m wide including the pole (left) and bin (right), 1.35 m deep and 2.3 m tall. Units are metres, Y-up, base at Y=0. The open side faces +Z, the glass back wall faces -Z. Origin is the shelter's centre, so `BusStops` rotates with `atan2(fx, fz)` like the other props.

Source and regeneration live in `img2threejs-busstop/` at the repository root: the sculpt spec (`object-sculpt-spec.json`), the generated factory (`src/createObjectModel.ts`) and the bake page (`harness/export.ts`). Run `npm run models:bus-stop` to re-bake or `npm run models:bus-stop -- --check` to verify it. The pavement slab used as the factory's root is dropped from the GLB.

`client/src/world/BusStops.ts` lazily loads the GLB with `GLTFLoader`, merges parts by material and instances them. `StreetFurniture` places one at about one in eight sidewalk bench slots beside commercial lots, in place of that bench and the nearby bin.
