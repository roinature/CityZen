# Handoff: region streaming (world expansion Phase 5)

The plan is in [world-expansion.md](world-expansion.md). Phases 1–5 are done.

## Where things stand

- **Branch:** `feat/region-streaming`, pushed. PR #13 is open, not merged.
- **Commits:**
  - d52155f: traffic in nearby towns.
  - 6c08c4f: cars cross borders.
  - 3f97151: trains cross borders.
  - b45f79b: far towns drawn simply. This commit also holds unrelated bus stop and ocean work.
  - ba4608d: only `img2threejs-busstop/` files, despite its message.
- **Tests:** all 314 pass. Typecheck is clean.
  - `drape.test.ts` "busy road network drapes in reasonable time" has a 3 s limit. It fails when the machine is heavily loaded and passes on a rerun.

## What was built

All of it is in `client/src/world/`.

### Traffic in nearby towns (`RegionView.ts`)

- `RegionView.update(dt, isNight, focus, paused)` calls `runTraffic` every frame.
  - `focus` is the explorer's position, or the camera target outside explore.
- A town gets its own `CarManager` and `TrainManager` when its edge is within `TRAFFIC_ON` (32 cells) of the focus. They are removed past `TRAFFIC_OFF` (48 cells).
- A neighbour runs `TRAFFIC_SHARE` (half) of the home town's car count.
- Each neighbour's traffic is stepped inside `withGround(tile.field, …)`, so it reads that town's ground.
  - Capture the home ground before the loop (`homeGround`). `getGround()` returns the neighbour's ground while inside the loop.
- `main.ts` wires it up:
  - `regionView.setHomeTraffic(carManager, trainManager)`;
  - `regionView.setTraffic(enabled, maxCars)` from the options.

### Cars across borders (`CarManager.ts`)

- `TrafficBorder { joined(gate), handOff(gate, car) }`. `RegionView.border(dx, dz)` builds one per town.
  - An exit at one edge maps to the entry at the mirrored edge of the next tile: `x: gate.tile.x - sign*DX[dir]*63`.
- A car reaching a joined exit is passed to the next town's `receive(tileX, tileZ, dir, crossing)`. It keeps its mesh, model and speed.
  - `handedOff` stops `removeMesh` from disposing the mesh it passed on.
- `spawnCar` doesn't make up cars at a joined entry: those come from the neighbour.
- The direction out is taken from the edge the car crossed, not `finalDir`. `finalDir` goes stale after a reroute.

### Trains across borders (`TrainManager.ts`)

- `TrainBorder { joined(tile, dir, leaving), handOff }`; `RegionView.railBorder(dx, dz)`.
- The next town launches the train at `EDGE_LEAD_IN + past`.
  - `past` is how far the nose had overshot the edge. Without it, one carriage goes missing at the border.
- `clip` hides carriages still off the map until all of them have crossed. `follow` keeps the leaving train's tail in step with the new lead.
- `spawnAmbientTrain` skips joined inbound portals.

### Far towns drawn simply

- `RegionView.runTraffic` sets `town.renderer.setDistant(…)`.
  - A town is distant past `DETAIL_FAR` (72 cells from its edge) and detailed again inside `DETAIL_NEAR` (56).
- `CityRenderer.setDistant` / `syncBlocks`:
  - one `InstancedMesh` named `distant-blocks`, one box per `CityBuildings.getFootprints()` entry;
  - `buildings.group` is hidden while the blocks show;
  - the blocks are rebuilt when the footprints array changes.
- `StreetFurniture.setDistant` hides everything except streetlights and trees. It tracks what it hid in `distantHidden`, so hiding meant to stay (`hideForGood`) isn't undone.
- `TreeModels.setDistant` swaps imported trees for low-poly `distant-trees` built from the same placements.
- Measured on a dense city two tiles away, cost in view:
  - full detail: 11.2M triangles, 1014 draw calls;
  - simple: 0.8M triangles, 350 draw calls;
  - not drawn at all: 0.5M triangles.

## Tests

- [trafficBorder.test.ts](../client/tests/trafficBorder.test.ts): a car and a train each cross a border.
  - The car test pins `Math.random` to [0.1, 0.6] to fix its route.
  - The train test needs [stubs/Class47Train.ts](../client/tests/stubs/Class47Train.ts) through a resolve hook. Node can't load the GLB models, and without them trains never leave the station.
- [regionGround.test.ts](../client/tests/regionGround.test.ts): traffic starts and stops with distance.
- [rendererGround.test.ts](../client/tests/rendererGround.test.ts): the far-town blocks swap in and out.
- Commands, run from the repo root:
  - all tests: `node --experimental-transform-types --no-warnings --test client/tests/*.test.ts shared/tests/*.test.ts`;
  - after changes in `shared/`, first run `npm run build -w shared`;
  - typecheck: `cd client && npx tsc --noEmit -p .`

## Checking in the browser

- The dev server is `npx vite --port 5287` in `client/`.
- The dev build exposes `window.__cityzen`: `client`, `city`, `world`, `explore`, `region`, `camera`, `scene`.
- To set up three towns in a row, with a dense city two tiles away:
  1. Explore Earth → Judean Hills → name it "Edgehills" → Found City.
  2. "＋ Expand east" → Found town, then from that town "＋ Expand east" → Found town again.
  3. In the far town: `await __cityzen.client.generateTown({ character: 'city', extent: 1 }, playerId)`.
  4. Go back to Edgehills: `client.leave(playerId)`, then `client.joinCity(region.tiles.find(t => t.dx === -2 && t.dz === 0).town.entry.cityId, 'Player', playerId)`.
  5. Aim the camera: `camera.lookAt(48, 32)`, `camera.setZoomPercent(0)`, `camera.rotate(2)`. The far town is then in view and still counted as distant.
- Look at a far town from a distance. Moving the camera target onto it makes it near again.
- Measure with `scene.renderer.info`:
  - set `info.autoReset = false` and reset it once per frame, or `render.calls` reads 1;
  - pick the far tile with `t.dx === 2 && t.dz === 0`, not `dx` alone.

## Not done / next ideas

- Tiles aren't loaded and freed as the player moves. The region (the home town and its 8 neighbours) is small enough to keep whole. This is needed only if the region grows.
- Far-town blocks are one colour each, picked by position. They could take the zone colour or light up at night.
- Only the 8 neighbouring tiles run anything. A town further out has no traffic at all.
- The "Later" items in world-expansion.md: a shared treasury, commuters between towns, and challenge mode.
