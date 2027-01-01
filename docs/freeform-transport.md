# Freeform transport: feature guide and development handoff

This is the handoff for the optional freeform roads/rails work, including polygon
lots, live reshaping, vehicle continuity, junctions and level crossings. The latest
completed step is **live junction and crossing updates when reshaping routes**.
The next session should start here rather than reimplementing the drawing mode.

## Player workflow and current behavior

1. Select a road or track and choose **Tile / Freeform** in the floating construction bar.
   Tile remains the default. Both representations can coexist in one saved city.
2. In Freeform, drag a route to draw a softened curve. Touch uses the existing
   begin/extend/confirm placement interaction. Switching modes cancels an unconfirmed stroke.
3. To change an existing route, enable **Reshape road** or **Reshape rails**, start
   on that route, and draw its replacement. The preview and host share the reshape planner.
4. Zone alongside freeform roads to create street-following polygon lots. Existing
   eligible zoning and developed lots also adapt when roads are drawn or reshaped;
   reopening the city or repainting the zone is unnecessary.

Supported drawing types are dirt road, street, avenue, highway, ordinary track and
electrified track. Freeform construction currently requires dry ground at ground
level. Tile mode keeps elevation controls. Stations, roundabouts, bridges and the
explicit crossing tool retain their existing placement workflows.

Cars follow the drawn road with right-hand lane offsets. Trains follow the rail
curve with separate directional track offsets and physical carriage spacing.
Tile approaches sweep into the freeform road direction; mesh and car path use the
same transition plan. Loops follow the actual curve rather than taking shortcuts
between adjacent occupied cells.

Roads use the shared road material, a crowned carriageway, kerbs, gutters, paving
joints and arc-length markings. At junctions, openings and markings are derived
from the current geometry. Native level crossings have a deck, flush rails,
animated barriers and warning lights at the physical intersection.

## Persisted geometry and ownership

| Representation | Authoritative data | Role of the grid |
| --- | --- | --- |
| Tile transport | Existing building type, position, orientation and elevation | Existing footprint ownership and connectivity rules |
| Freeform transport | `PlacedBuilding.freeformSegments` | Reserves clipped ribbon pieces; road and rail layers remain separate |
| Street-following zoning | `PlacedBuilding.parcel` (`RoadParcel`, version 1) | `parcelIds` is a spatial index; it does not define lot shape |
| Legacy zoning | Existing tile entity until eligible adaptation succeeds | Original ownership remains if conversion is blocked |

All transport/parcel geometry uses **cell-space coordinates**. Renderers apply
`CELL_SIZE` and terrain draping. Do not mix world units into persisted geometry.

A `FreeformSegment` stores endpoints `a`/`b`, shared normals `n0`/`n1` and cumulative
`distance`. A saved piece can contain several source segments, including segments
from different branches at a junction. Geometry is clipped to its live footprint:
bulldozing a piece removes that part of the route, not the whole original stroke.
Normals avoid ribbon seams and `distance` keeps markings/sleepers aligned across pieces.

The host derives reserved pieces from the path. Client-supplied positions are not
authoritative for the corridor. `isValidFreeformPath` currently allows 2–2048 points,
finite in-bounds coordinates, total length from 0.1 cells to `gridSize * 8`.
`planFreeformTransport` subdivides input spans to at most 0.2 cells; half-width is
0.43 times the transport type's EW footprint depth. These are implementation
constants, not new UI controls.

A `RoadParcel` stores its polygon boundary, matching **17 front/back samples**,
width, depth, area, centre and a road-centreline access attachment. Ownership
survives removal of the street. `surfacePolygons` is the common shape query for
parcels, native transport ribbons and ordinary rectangular buildings. Use polygon
intersection and `parcelAt` for shape-sensitive operations; coarse cell overlap
alone is insufficient. Several disjoint lots can share an indexed cell, including
one indexed beside a road.

Lot cost/capacity calculations use `zoneLandArea` rather than assuming each entity
occupies exactly one cell. Conversion/reflow preserves entity IDs, land area,
density, development and construction state. It does not recreate the property.

## Zoning, building shape and live adaptation

`shared/src/logic/roadParcels.ts` owns parcel generation, quoting, road access,
legacy conversion and live reflow. Agriculture/farms are excluded by
`isParcelZone`; specialized infrastructure keeps its own placement rules.

- `planRoadParcels` / `quoteRoadParcels`: make and validate new street-following lots.
- `planExistingRoadLots`: plan equal-area conversion of eligible legacy lots.
  Blocked conversions are discarded without deleting the original properties.
- `CityRoom` uses `roadLotAdaptationVersion: 1` to run the legacy load adaptation
  once. Do not reset the marker on every load: later intentional tile zoning and
  authored native boundaries must survive reloads.
- `proposedFreeformRoads` / `planLiveRoadLots`: build the future road layout and
  preflight neighbouring lots before applying a new road or a reshape.
- Live reflow first bends existing frontage strips with the replacement road,
  preserving shared edges/order and area. It falls back to the existing-lot planner
  where needed. If an affected lot cannot fit safely, the road edit is rejected.

The client uses polygon zoning previews/surfaces and `ParcelFrontage.ts` to warp
building geometry into the saved frontage. Walls, roofs and authored details use
the same samples; normals, public entrances and collision polygons are transformed
consistently. `CityBuildings.ts` and `TownImpostor.ts` apply frontage data to detailed
and distant geometry. `RoadAlignment.ts` remains relevant for ordinary buildings
beside curved roads; rotation alone is not a replacement for polygon parcel shape.

## Reshape transaction and network contract

The important request field is `PlaceBuildingsPayload.replaceFreeformIds` alongside
`freeformPath`. It is an edit request, not permission to delete every entity that
happens to share a route's reservation cells.

1. `selectFreeformRoute` clips live centrelines and walks the straightest connected
   continuation from the stroke start. It stops at ambiguous continuations and
   tracks selected **segment indices per owner**, including wide-ribbon side pieces.
2. `planTransportReshape` separates whole-piece removals from retained shared pieces.
   A shared junction loses only the edited arm; unrelated segments stay in place.
3. The planner finds protected connections: native terminal branches, connected
   route ends, and qualifying tile/station approaches. It pins the replacement
   stroke through those attachments with a smooth displacement field.
4. Client quote/preview and host both plan the constrained path. The host validates
   the corridor, lot reflow, terrain, collisions, requested IDs and affordability.
5. `CityRoom.placeFreeformTransport` wraps replacements in a transaction. Failure
   restores state and existing entity objects, with no outgoing partial edits.
6. Success emits **one `S2C.BUILDINGS_UPDATED`** containing changed/new `buildings`,
   `removedIds`, and final `resources`. Receivers apply removals and upserts together.

`applyBuildingChanges` in `shared/src/logic/placement.ts` clears old grid slots,
removes deleted entities, replaces changed ones, appends new ones, and indexes the
final footprints. Both `client/src/main.ts` and the remote cached state in
`P2PGameClient.ts` consume this contract. Existing non-replacement placements still
use their existing placement events; do not assume all transport work emits the
same event sequence.

**A subtle bug already fixed:** validation works against copies of retained junction
pieces. At commit time, find the actual live entity by ID before appending new
segments. Appending to the quoted copy silently preserves only the old branch and
leaves the replacement trunk disconnected. The shared-junction tests cover this.

## Live junctions and crossings

`shared/src/logic/transportTopology.ts` derives current ground-level topology from
clipped native centrelines and tile/station track geometry. Spatial buckets limit
intersection comparisons. Same-family meeting points with at least three arms
become junctions. Road/rail centreline intersections become level crossings;
co-occupying a grid reservation is not enough.

Crossings carry the physical point, road/rail tangents and widths, owner IDs and
occupied crossing-cell keys. Those keys bridge exact geometry and the existing
cell-based train reservations/car stopping logic. Elevated/bridge geometry is
excluded from this ground-level derivation.

Consumers:

- `FreeformNetwork.ts`: splits native routing edges at physical intersections and
  joins; `RoadNetwork.ts` also recognizes native and mixed approach junctions.
- `RoadNetwork.ts` / `RailNetwork.ts`: use actual native crossing-cell keys while
  preserving legacy tile-only crossing behavior. Parallel native ribbons sharing
  cells must not trigger barriers or crossing speed/stop rules.
- `FreeformTransportSurface.ts`: locally slices source segments for kerb openings,
  clears junction/crossing markings, and flattens the road crown near meetings.
- `RailSurface.ts`: rebuilds crossing decks and animated gate rigs at native
  intersection points, oriented to the current rail tangent. Rebuild removes old
  rigs and uses the new crossing keys for animation.

T branches remain pinned at their attachment. A through intersection with another
intact route can move to the new physical meeting point. This is constrained
redrawing, not a general editor that drags entire connected networks or stations.

## Vehicle continuity during edits

Managers include saved geometry in network signatures, so editing segments under
unchanged IDs also invalidates routes. Rebuilds must not rely solely on array
identity or building IDs.

**Cars:** `CarManager.ts` detects affected trips, preserves the same car/mesh and
physical pose, waits visibly through replacement construction, then uses
`traffic/rejoinPath.ts` to join the new lane ahead with a forward tangent. Lane
preference, stop-line controls and following gaps are retained. Unrelated edits
keep the current path. An unavailable connection leaves the car visible and
waiting for a later retry; it does not spawn a replacement.

**Trains:** `TrainManager.ts` uses `rejoinRailPath.ts` to retain the old occupied trail
under the entire formation and splice only ahead of its nose. Preserve each
carriage's individual spacing/pose, reservations, electric-route restrictions,
boarding state, rider identity and cumulative border progress. Repeated edits must
retain the already occupied trail. An old crossing stays protected until the
trailing carriage clears it, even after the visible crossing layout is rebuilt.
An unavailable/incomplete route holds the full train visibly in place.

See also [traffic lifecycle](traffic-lifecycle.md). Smooth rejoining is a visual and
routing continuity mechanism; it does not promise that a moving vehicle is instantly
on top of the newly drawn road while merging from its previous physical position.

## File map for resuming development

| Concern | Start here |
| --- | --- |
| Input, preview, edit selection | `client/src/input/BuildMode.ts`, `client/src/ui/RoadElevationBar.ts` |
| Ribbon validation, sampling, footprint clipping | `shared/src/logic/freeformTransport.ts` |
| Route selection, branch retention, protected attachments | `shared/src/logic/transportEdit.ts` |
| Junction/crossing derivation | `shared/src/logic/transportTopology.ts` |
| Polygon lots and live reflow | `shared/src/logic/roadParcels.ts`, `parcelGeometry.ts` |
| Placement, transactions, load migration | `shared/src/sim/CityRoom.ts`, `shared/src/logic/placement.ts` |
| Request/update payloads and saved fields | `shared/src/types/events.ts`, `building.ts`, `city.ts`, `grid.ts` |
| Remote state application | `client/src/main.ts`, `client/src/network/p2p/P2PGameClient.ts` |
| Physical curve graph and tile transitions | `client/src/world/FreeformNetwork.ts`, `RoadTransitions.ts` |
| Car/rail routing | `client/src/world/traffic/RoadNetwork.ts`, `client/src/world/RailNetwork.ts` |
| Transport meshes/gates | `client/src/world/FreeformTransportSurface.ts`, `RoadSurface.ts`, `RailSurface.ts` |
| Vehicle edit recovery | `client/src/world/CarManager.ts`, `TrainManager.ts`, `traffic/rejoinPath.ts`, `rejoinRailPath.ts` |
| Building warp, lot display and picking | `client/src/world/ParcelFrontage.ts`, `CityBuildings.ts`, `TownImpostor.ts`, `ParcelOverlay.ts`, `BuildMode.ts` |

## Verification and reproduction

The completed junction/crossing pass built both workspaces successfully and passed
**70 targeted tests**: the 68-test regression selection below plus two subsequently
added tile-attachment/distant-branch rejection cases in `transportReshape.test.ts`.
This records that pass, not a claim that the entire repository suite was run.

Run from the repository root; build shared first because tests import its emitted
package. Use a Node version supporting `--experimental-transform-types` and
`node:module.registerHooks` (the client test loaders use it).

```sh
npm run build -w shared
npm run build -w client
node --experimental-transform-types --no-warnings --test \
  shared/tests/transportReshape.test.ts \
  shared/tests/liveRoadLots.test.ts \
  shared/tests/existingRoadLots.test.ts \
  shared/tests/freeformTransport.test.ts \
  client/tests/transportJunctions.test.ts \
  client/tests/trafficRoadReshape.test.ts \
  client/tests/trainRailReshape.test.ts \
  client/tests/rail.test.ts \
  client/tests/freeformRoutes.test.ts \
  client/tests/freeformSurface.test.ts \
  client/tests/roadTransitions.test.ts
```

For deeper parcel/building changes also run `shared/tests/roadParcels.test.ts`,
`client/tests/roadParcels.test.ts`, `client/tests/roadAlignment.test.ts` and
`client/tests/wideRoadAlignment.test.ts`. The full suite is `npm test`.

The focused tests cover shared road/rail junction ownership, pinned T branches,
atomic replica/grid updates, mixed tile attachments, rejected edits without side
effects, true/moving crossings, parallel near misses, routing onto retained branches,
gate rebuild/animation, lot identity/area/development, carriage continuity and car
lane/pose continuity through construction and repeated edits.

A real Chrome/WebGL fixture also drew a road trunk, a terminal road branch and a
rail crossing, reshaped the trunk, rebuilt meshes/gates, and verified the branch
remained routable. It reported one junction, one moved crossing and one gate rig,
with zero uncaught or shader errors. The resulting screenshot was visually inspected.
This was an isolated fixture using production classes, not a full multiplayer
playthrough or a packaged desktop/touch-device test.

Session-local fixtures/logs are **outside the repository** at
`/Users/roibenhaim/Documents/Codex/2026-12-31/h/work/`: `check-live-junctions.mjs`,
`live-junctions.png`, `junction-regression.log`, `junction-last-tests.log`,
`junction-shared-build.log`, and `junction-client-build.log`. Earlier fixtures there
cover lots, cars and trains. These scripts have local paths/Chrome assumptions;
the committed tests above are the portable regression source of truth.

## Known limits and next-session priorities

- Ground-level, dry-land drawing only; freeform bridges, tunnels, elevation and
  station/roundabout reshaping are not implemented by this work.
- Selection follows the straightest continuation and stops at ambiguous forks.
  There are no persistent user-facing route IDs, draggable spline handles or a
  general intersection editor. A start close to several arms needs careful testing.
- Protected attachments must remain within 3 cells of the replacement stroke;
  incompatible pins reject the edit. Nearby lot fitting is also bounded and may
  reject large/tight bends. Keep the rejection behavior atomic rather than forcing
  overlaps, deleting properties or silently dropping branches.
- Native lot chains and transport junction selection are separate algorithms.
  Dense intersections, tight loops, multilayer approaches, wide-road changes and
  complex neighbourhood reflow deserve more coverage before generalizing them.
- Crossing gates/decks align to the local rail tangent. Oblique crossings use a
  width/sine extent with caps; the deck/prop layout is an approximation for very
  shallow angles and curved/wide crossings. Parallel near misses are covered;
  shallow-angle, adjacent-crossing and larger-map stress tests remain worthwhile.
- Topology is derived on rebuild and consumed by several systems. No large-city
  performance benchmark was completed. If caching is added, invalidate by geometry
  content/revision, including same-ID/in-place segment edits.
- Do not regress legacy tile-only behavior or remove the Tile/Freeform switch.
  Existing saves must preserve both representations and parcel ownership.
- The latest browser pass did not validate two real peers, every model/road tier,
  mobile input or packaged desktop rendering. A useful next validation is a two-peer
  reshape while cars and a long train occupy a junction/crossing, followed by save/reload.

When returning: reproduce the focused tests, inspect the current UI in a real city,
and choose the next scope (visual polish, explicit junction editing, difficult lot
layouts, or elevated transport). Preserve the shared geometry/transaction contracts
before extending the representation.
