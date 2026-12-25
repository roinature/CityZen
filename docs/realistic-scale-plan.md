# Realistic scale: one 12 m cell, real lanes

Status: plan, not started. Covers steps 1 and 2 of the busy-streets work. Steps 3 (parked cars along curbs) and 4 (the ambient GPU traffic and crowd layer) build on this and get their own plans.

## Why

The street and the land disagree about how big a cell is:

| | Where | Metres per cell |
|---|---|---|
| People, cars, sidewalks | `HUMAN_HEIGHT = 0.142` (1.70 m) in `client/src/world/HumanScale.ts`, `UNITS_PER_METRE` in `client/src/world/CarScale.ts` | ~12 |
| Terrain, elevation data, farm acres, map export | `CELL_METRES = 50` in `shared/src/terrain/sites.ts`, `scripts/sample-earth-sites.py` | 50 |

So hills are drawn about 4x flatter than they would be next to a person, and a town covers 3.2 km of real land while you walk across 770 m.

Lanes are also wrong. `LANE = 0.25` in `client/src/world/traffic/RoadNetwork.ts` puts one lane in each half cell, which makes every lane 6 m wide. Real lanes are 3.0 to 3.6 m. A street therefore reads as an empty two-lane country road, with real-size cars lost in it.

**Decision:** one cell is 12 m everywhere. Street-level sizes stay as they are. The terrain and the lane layout change to match them.

---

## Step 1: one scale

### 1a. A single constant (small PR, no visible change)

- Move `CELL_METRES` to `shared/src/constants/grid.ts` and set it to `12`. Export it from `@cityzen/shared` as now.
- Derive the other scale constants from it:
  - `TRUE_TERRAIN_SCALE = 1 / CELL_METRES` (in `shared/src/terrain/height.ts`).
  - `UNITS_PER_METRE = CELL_SIZE / CELL_METRES` (in `CarScale.ts`).
  - `HUMAN_HEIGHT` stays the literal `0.142` (0.142 × 12 m = 1.70 m). Baked models (the ambulance), crew prop scales (`HUMAN_HEIGHT / 0.142`) and the asset check scripts were authored against that exact value, so deriving it would shift them by 0.2% and break their exact checks.
- Until 1b lands, keep the terrain on its old spacing with a temporary `TERRAIN_SAMPLE_METRES = 50` in `sites.ts`. That way this PR moves no hills.
- `client/src/world/Ocean.ts` (`METRES`), `client/src/ui/BuildingCard.ts` (acres) and `client/src/cart/townCart.ts` (`cellMetres`) then follow automatically.
- Check `GIGANT_UNITS_PER_METRE` in `KawasakiNinja.ts`. It is a separate hand-tuned scale, and it should be stated in terms of `UNITS_PER_METRE` if it means the same thing.

### 1b. Resample the elevation data at 12 m

In `scripts/sample-earth-sites.py`:
- Set `CELL_METRES = 12`.
- Set `ZOOM = 15`. Terrarium tiles at z15 are about 4.8 m per pixel at the equator. z13 (about 19 m per pixel) is coarser than a 12 m cell.
- Sample bilinearly between the four nearest pixels, not by nearest pixel, so slopes don't come out stepped.
- Regenerate the bundled grids (`elevations.ts`) and the region files (`client/public/terrain/<site>.bin`). The number of cells is unchanged (64x64 per tile, 5x5 tiles per region), so file sizes stay about the same.

Consequences to check:
- **The site's character.** A home tile now covers 768 m around the site centre instead of 3.2 km. Coastal sites whose shore was 400 m to 1.6 km from the centre lose their sea, and some sites become nearly flat or all cliff. Write `scripts/audit-sites.ts`: for every site, before and after, print the water %, the steep %, the elevation range and whether the starter entrance still finds land. Move each site's latitude and longitude until the town looks like the place it's named after.
- **The steep threshold.** `terrainCell` marks a cell steep above a 0.40 grade, and that grade is now measured over 24 m instead of 100 m, so more cells will cross it. Use the audit to pick the threshold, and keep enough land to build on at the starter entrance.
- **Road grading.** Avenues dragged over steep patches already level their shoulders (`shared/tests/roadGrading.test.ts`). Hills 4x steeper will exercise this much more. Check the drape on bridges and rail too.
- **Terrain Height option.** Keep the default at 100% (true scale). It's the point of the change. The 0–200% slider stays.
- **Farm sizes.** A 4x4 farm drops from 9.9 acres to 0.57. Show the area in m² or hectares below 1 acre, and check that `getFarmOutput` doesn't assume real acreage.

### 1c. Migrate saved towns

Saved grids store their own `cell.terrain` marks (water and steep), but heights are recomputed from the site data when the town is drawn. After 1b, an old save would show water marks over dry land and buildings sitting on new hills.

- Add `cellMetres` to the city state. A missing value means 50.
- On load (`CityRoom` / `LocalCityHost`), if `cellMetres !== 12`:
  1. Re-apply the site terrain to a fresh grid.
  2. Buildings that now stand on water are removed and refunded at their full build cost. Report them in one notice ("The survey moved the coast: 3 buildings removed, $12,400 refunded").
  3. Buildings on cells that are now steep stay, and the existing grading levels them.
  4. Clear the old terrain marks and write the new ones, then set `cellMetres = 12`.
- Expanded worlds (several tiles) migrate tile by tile. Border roads still meet, because tile boundaries stay on the same cells.
- `townCart` map export: bump `version` to 2. Importing a version 1 map keeps its layout, because only the metadata changes.
- The alternative of keeping old worlds on 50 m data was rejected: it means two scales and two data sets, forever.

### Tests for step 1

- Update the shared and client tests that pin heights against the Judean Hills / `INLAND` / `COAST` fixtures (`terrainHeight`, `regionGround`, `drape`, `vehicleGround`, `rendererGround`, `outerWall`, ...). Most read `TRUE_TERRAIN_SCALE` and will follow; the ones with literal expected values need new numbers.
- New: a legacy save at 50 m loads, migrates once, and loads unchanged the second time.
- New: the site audit runs in CI as a test with thresholds. Every site keeps a buildable starter entrance and at least N% buildable land.

---

## Step 2: real lanes

### 2a. A shared road profile table

New `shared/src/constants/roadProfiles.ts`: the single description of each road type's cross-section. `RoadNetwork`, `RoadSurface`, curb stops, parking (step 3) and the ambient layer (step 4) all read lane positions from it, and nothing else hard-codes them. Offsets are measured in cells from the road's centre line, positive to the right of travel.

| Road (width) | Per direction, from the centre outward | Lanes each way |
|---|---|---|
| Dirt (1 cell) | 3.0 m lane, then gravel and grass verge | 1 |
| Street (1 cell, 12 m) | 3.3 m lane · 2.4 m parking lane · gutter | 1 |
| Avenue (2 cells, 24 m) | 1.5 m half-median · 3.3 m · 3.3 m · 1.5 m bike lane · 2.4 m parking | 2 |
| Highway (3 cells, 36 m) | 2.0 m half-median (barrier) · 3.6 m · 3.6 m · 3.6 m · 3.0 m shoulder · verge | 3 |

```ts
interface RoadProfile {
  laneCentres: readonly number[]; // cells from the centre line, innermost lane first
  laneWidth: number;              // cells
  parking: { centre: number; width: number } | null;
  bike: { centre: number; width: number } | null;
  median: { half: number; kind: 'paint' | 'kerb' | 'barrier' } | null;
  shoulder: number | null;
}
```

Invariant test: lanes, parking, bike lane and median don't overlap and fit inside half the road's width.

Roundabouts: check that `getRoundaboutGeometry` gives ring lanes 3.5 to 4.5 m wide, and adjust `laneRadius` if not.

### 2b. Lane positions in `RoadNetwork`

Today `laneLat` assigns lanes by row of cells: on a wide road, each row carries the traffic on its side, and the middle row of a highway carries the innermost lane of both sides. Lanes don't line up with cells any more, so:

- `laneLat(tile, dir, lane)` becomes the road's centre line (from `bx`/`bw` or `bz`/`bd`, not `tile.row`) plus `rightSign(dir) * profile.laneCentres[lane]`. Any row of a wide road can carry any lane.
- `pref` (0 or 1) becomes a lane index from 0 to n-1. `lanePreference` finds the nearest lane centre.
- Lane choice: take the inner lane before a left turn and the outer lane before a right turn. Otherwise spread cars evenly. A lane change is a sideways glide over about 2 s, allowed only between junctions and only into a gap.
- Junctions: turn paths, stop lines (`TrafficLights.ts`) and the wide-road alignment rule (`wideRoadAlignment.test.ts`) recomputed from the profile. Left turns from the inner lane on avenues get a turning pocket in the median.
- Town borders (`trafficBorder.test.ts`): the profile is symmetric, so lanes still meet across a border.

### 2c. Vehicles: `CarManager.ts` and the code it calls

- `LANE_TOL` 0.2 (2.4 m, which spans two real lanes) becomes `0.45 * laneWidth`. Retune `CROSS_TOL` to match.
- Stopping at the curb: buses, taxis, garbage trucks, police and ambulances pull into the **parking lane** and stop there, instead of stopping in the travel lane. Update the curb offsets in `GarbageCrewSequence`, `PoliceCrewSequence`, `AmbulanceGurneySequence`, `EmergencyVehicleDoors` and the bus stops.
- Also read lane positions from the profile in: `DepotDriveway.ts` (`DRIVEWAY_CUT_HALF`), `explore/Gps.ts`, `explore/ExploreMode.ts` (player driving and lane snapping), `RegionView.ts` (traffic in neighbouring towns), and the rail crossing spans in `RoadSurface.ts` (`[-0.5, -0.31]`, `[0.31, 0.5]`).
- **Speeds (needs a decision).** `BASE_SPEED = 2.2` cells/s is 26 m/s, about 95 km/h on a city street, and `TURN_SPEED` 1.4 is about 60 km/h through a corner. Real speeds would be about 40 km/h on a street (0.9 cells/s), 60 km/h on an avenue and 100 km/h on a highway. They look right at street level but slow from the city camera. A middle ground: realistic speeds plus a faster simulation speed on the city camera.

### 2d. Road markings: `RoadSurface.ts`

Draw every marking from the profile:
- Dashed white lane dividers, and a double centre line on streets and avenues.
- Parking-lane T-marks, painted or kerbed medians, and the bike lane in coloured asphalt.
- Highway: barrier, shoulder and rumble strip.
- Tyre-wear tracks follow the real lane centres (they replace the `lanes` list built at line 288).
- The junction stripes in `approach()` are drawn per lane.

Keep the curb, gutter and sidewalk where they are, since sidewalks don't change.

### Tests for step 2

- Update: `trafficFlow`, `trafficLifecycle`, `trafficBorder`, `wideRoadAlignment`, `roundabouts`, `carDriving`, `carTakeover`, `commuterTraffic`, `crowd` (crossing distances).
- New: the profile invariants (2a). Every lane centre lies on asphalt in `RoadSurface`'s output. Cars on a two-lane avenue use both lanes and change lanes before turns. Service vehicles stop with their wheels inside the parking lane.
- Manual: PerfHud and street-view screenshots of one busy junction, on each road type, before and after.

---

## Order of pull requests

1. **1a** Single scale constant. No visible change.
2. **1b + 1c** Terrain resample, site audit and save migration. These ship together, so no save ever sees new heights with old marks.
3. **2a + 2b** Profile table and lane positions in `RoadNetwork` (traffic uses the new lanes, still under the old markings).
4. **2d** Road markings from the profile.
5. **2c** Curb stops, plus the speed retune once you decide on speeds.

After these, step 3 (parked cars) only needs to read `profile.parking` and fill slots. Step 4 (the ambient layer) packs the same lane centrelines into its path texture.

## Decisions for you

1. **Speeds:** realistic (street 40 km/h) with a faster simulation on the city camera, or keep today's arcade speeds?
2. **Coastal sites that lose their sea at 12 m:** move the site centre toward the shore (recommended), or accept the change?
3. **Avenue cross-section:** a bike lane plus parking (as above), or a third traffic lane each way?
