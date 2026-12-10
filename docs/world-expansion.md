# World expansion plan

Each player has their own world. From any town they own, they can found a new town on a neighbouring tile with one click. Over time their towns form one region, and explore mode lets them travel across all of it without a loading screen.

Nothing is shared between players yet. A challenge mode, where cities compete, comes later and is out of scope here.

## Where we start

| Area | Today | File |
|---|---|---|
| City size | One 64×64 grid per city, 1 unit per cell | [grid.ts](../shared/src/constants/grid.ts) |
| Earth sites | 52 real places, each one 64×64 patch of 50 m elevation | [sites.ts](../shared/src/terrain/sites.ts) |
| Site positions | `wx = 100 × (index + 1)`, `wz = 100`, so no two sites touch | [sites.ts](../shared/src/terrain/sites.ts) |
| Neighbours | Roads touching a grid edge become `edgeConnections`; clicking one loads the city at `wx ± 1` / `wz ± 1` | [edgeConnections.ts](../shared/src/logic/edgeConnections.ts), [main.ts](../client/src/main.ts) |
| Hosting | The player's browser runs and stores their towns (IndexedDB) | [LocalCityHost.ts](../client/src/network/p2p/LocalCityHost.ts) |
| Explore mode | One city's grid; anything outside 0..63 is `'outside'` | [ExploreWorld.ts](../client/src/world/explore/ExploreWorld.ts), [ObstacleMap.ts](../client/src/world/explore/ObstacleMap.ts) |
| Scenery | A decorative hill model around the city that can't be built on | [Countryside.ts](../client/src/world/Countryside.ts) |

Two things already work in our favour:

- **The spacing.** Sites are 100 world units apart, so an expansion town's position can be its site's position plus its tile offset. With that, the existing `findAdjacentCity` and edge-road travel work for expansion towns without any changes.
- **Each town is a normal city.** If every tile is its own `CityRoom`, the simulation, saving, build mode and edge connections all work without changes. The new work is in founding tiles, terrain, and rendering several towns at once.

The legacy central server (`?server`) is left as it is and doesn't get expansion.

## Decisions

| Question | Decision |
|---|---|
| What is a tile? | A 64×64 square next to the player's towns, identified by its offset `(tx, tz)` from the home site. The home town is `(0, 0)`. |
| How do you claim one? | Click a free neighbouring tile and name the town. No road, cost or population requirement. |
| How big can a region get? | 5×5 tiles (up to 25 towns, 16 km square), the area the terrain data covers. |
| Economy | Each town keeps its own budget. A shared treasury is optional later work. |
| Build mode | Edit one town at a time. Neighbouring towns are drawn around it, and one click moves you across. |
| Explore mode | Seamless across towns. The tile the player is on and its 8 neighbours are loaded, and tiles stream in and out as they travel. |
| Terrain | Real Earth elevation continues across tiles, so a coastline or river carries on into the next town. |

## Phase 1: Tiles and terrain (done)

- `tile?: { tx, tz }` on `CityState` and `WorldCityEntry`. A missing tile means the home tile, so existing saves load unchanged. The helpers (`tileKey`, `tileWorldPosition`, `isTileInRegion`) are in [regions.ts](../shared/src/terrain/regions.ts).
- `terrainCell` and `applySiteTerrain` read any tile in the 5×5 region. The home tile always reads the bundled grid, and each tile works out its slopes only from its own cells, so existing towns are unchanged.
- The terrain around each site is in `client/public/terrain/<site>.bin` (about 100 KB each). It's fetched the first time a town beyond the home tile needs it (`loadSiteRegion`). `scripts/sample-earth-sites.py --regions` regenerates the files.
- The local host and `resolveSiteConflicts` treat towns at the same site but on different tiles as separate towns.
- Tests: [regions.test.ts](../shared/tests/regions.test.ts).

## Phase 2: Found a town next door (done)

- **Buttons:** in build mode, a button sits beside the middle of each edge of the town. A free tile shows **＋ Expand north** (or east, south, west), which asks for a name (suggested: "Afula East") and founds the town. A tile that already has a town shows **← Afula** and takes you there. Buttons don't show past the edge of the region, in someone else's town, in read-only views, or in explore mode ([TerritoryControls.ts](../client/src/ui/TerritoryControls.ts)).
- **Founding:** `LocalCityHost.expandTerritory` checks the tile is in the region and free, loads its terrain, and refuses tiles that are all open sea. The new town is then opened, and if founding fails the player is returned to the town they were in.
- **Starting layout:** the new town's starter street comes in from the edge it shares with the town it was founded from, level with that town's border road if it has one, so the two are joined at once. A town that is reset gets its street on the edge facing home (`createStarterLayout`).
- The legacy server (`?server`) doesn't offer `expandTerritory`, so it shows no buttons.
- Tests: [territory.test.ts](../client/tests/territory.test.ts).

## Phase 3: See the neighbours from build mode (done)

- **[RegionView.ts](../client/src/world/RegionView.ts)** draws the 8 tiles around the town on screen:
  - The player's other towns are drawn by their own read-only `CityRenderer`, placed at `(64·dx, 0, 64·dz)` and redrawn every few seconds when their buildings change. The local host lends their live state through `getTownState`.
  - Open land is drawn as that tile's terrain map (green buildable, blue sea, ochre steep), a little paler than a town.
- **Countryside:** the hills model is twice as wide and the 3×3 tiles around the town are kept level, so the hills now ring the neighbourhood instead of the single plot. The road out of the home town is hidden when a town stands south of it.
- **Camera:** it can pan three quarters of a plot past each edge, far enough to see the neighbours.
- **Moving across:** tapping one of the player's towns with the pointer tool opens it (`BuildMode.onOutsideTap`).
- **Fix:** an expansion town's own ground is now shaded from its own tile's terrain, loading it first if needed. Before, it showed the home tile's shading.

## Phase 4: Explore across towns

- **Region coordinates:** explore mode counts cells from the home tile's corner, so cell `(70, 10)` is cell `(6, 10)` of tile `(1, 0)`.
- **`RegionWorld`** replaces `ExploreWorld` behind the same interface (`surfaceAt`, `typeAt`, `groundY`, `obstacles`, ...). Each lookup finds the tile and asks that town's `ExploreWorld` with local coordinates.
- **Travellers** already work in cells, so drive, walk, fly and boat only need a world that stretches across tiles.
- **Active town:** the tile under the player is the active town, so fuel, repairs and payments go to the right budget.
- **Minimap:** stitched from each town's image.

## Phase 5: Streaming and life between towns

- Keep the tile under the player and its 8 neighbours loaded, and free the rest.
- Use simpler buildings for towns that aren't next to the player.
- Cars and trains cross borders on joined roads and rail instead of vanishing at the edge. This needs `calculateEdgeConnections` to record rail as well as roads.

## Later

- An optional shared treasury and commuters between a player's towns.
- **Challenge mode:** cities from different players' worlds compete. This will need its own design for how worlds meet.
