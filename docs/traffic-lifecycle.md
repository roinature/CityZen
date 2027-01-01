# Traffic stays visible until a physical exit

Cars no longer shrink at trip ends, after prolonged waits, when reducing the
traffic limit, or after editing roads. All ambient/imported cars and service
vehicles stay at their normal driving scale. Spawn growth is also removed.

An ambient car reaching a normal road destination plans its next trip from its
current position. A ridden car keeps the same continuation behavior. New routes
are built from the current position, heading and lane. They do not connect
backward to a tile midpoint or choose a fresh random lane. The first curve has
a forward tangent. If a garage entrance is already behind a car, it circles
back along connected roads rather than reversing toward the doorway.

When a car needs to leave, it plans a real departure to a reachable map exit or
a depot's enclosed garage. Service vehicles prefer their home garage. A car is
removed only after its whole body has crossed the map boundary or it has reached
the deep garage-bay point. Garage arrivals remain full size and are hidden by
the enclosure before disposal. The depot and bay position are rechecked before
hiding; a removed building cannot serve as an invisible exit.

If there is no reachable exit or garage, a car remains visible. If its road was
removed, it waits where it is and periodically retries routes; rebuilding the
road lets it recover. Consequently, reducing the limit or disabling traffic
stops new spawns and drains reachable cars naturally; cars in a closed network
can remain until an exit/garage becomes available. Visible retirees occupy
population slots so they cannot generate an unbounded stream of replacements.
Raising the limit or re-enabling traffic resumes waiting ambient cars that have
not already committed to a departure.

Lights and crossing signals still apply to departing cars. Legitimate queues
do not trigger the stuck watchdog. The watchdog requests a departure instead of
deleting a car. Failed service continuation uses the same departure path.
Explicit city clear/reload still tears down the old scene.

## Parking lots

A finished ambient trip may end in a free bay of an open parking lot. The car
reserves the bay, turns in at the entrance (giving way to oncoming cars when it
crosses their lane), keeps right along the lanes and aisles and parks nose first.
It is then an ordinary parked, boardable car. When the town wants another car on
its roads, one may set out from a bay instead of appearing at a kerb: it backs
into the aisle if it is nose-in, pulls away, waits at the lot's edge for a gap
and joins its lane. A car with the lot's road gone still finishes parking.

`ParkingLayout.ts` lays the lot out, `ParkingRoutes.ts` turns that into drives in
and out, and the "Parking trips" part of `CarManager.ts` runs them. Bays by the
closed end of an aisle have no room to back out of, so traffic leaves them alone.
Motorcycles, long and articulated vehicles and lots on freeform roads or only one
tile deep are not used by traffic either. See `client/tests/parkingTraffic.test.ts`.

## Freeform road and rail edits

The [freeform transport handoff](freeform-transport.md) documents live route
reshaping, car lane rejoining, full-formation train trail preservation, atomic
junction changes and moving level crossings. It includes the relevant source
files, regression commands and remaining limits. Keep those continuity guarantees
when changing the vehicle lifecycle described here.

## Validation

```sh
node --experimental-transform-types --test \
  client/tests/trafficLifecycle.test.ts client/tests/serviceVehicles.test.ts

# With Vite running on port 5173:
PLAYWRIGHT_MODULE=/tmp/cityzen-browser/node_modules/playwright/index.mjs \
  node scripts/check-traffic-lifecycle.mjs
```

All 23 targeted tests passed: repeated trips, full-size waiting, reduced/disabled
traffic, off-map departures, enclosed garage arrivals, deleted/restored roads
without teleporting, stuck recovery, legitimate signal waits, bounded population
and resumed traffic; forward mid-block/corner joins, missed garage entrances
and preserving both wide-road lanes; plus existing service-fleet/emergency/garage checks.

The isolated real-game Chrome fixture uses 1,598 buildings and 20 cars, including
all four imported car models. Over 120 simulated seconds it retained all 20
original cars, recorded 96 route changes, zero removals/shrinking and maximum
per-frame movement 0.0367 cells. Reducing the limit to zero without exits and
then removing all roads kept all 20 visible at full size. Zero uncaught browser
errors. Results are in `traffic-lifecycle-results.json`; the full workspace build
also passed.

The forward-motion check measures every moving car against its previous body
heading. The final two-minute real-game run recorded zero backward-motion
steps (minimum forward alignment 0.834), while retaining all 20 original
cars at full size. The mid-block and corner regressions failed before the fix.

## Wheel animation

Road traffic, player-driven vehicles and service fleets roll their wheels from
actual signed travel distance. Stopped cars, blocked cars and parked cars keep
their wheels still; reversing changes the rolling direction. The front axle
steers with the player's steering input or the traffic path's curvature.

`VehicleWheels.ts` separates tyre and rim components from the existing textured
meshes and caches the resulting geometry. Vehicles share geometry and materials
but have independent steering and spinning pivots. Animated pivots stay with the
same mesh when the player takes control, parks and re-enters. Procedural service
fallbacks also animate, then hand over to the imported model's wheel rig.

`check-vehicle-wheels.mjs` checks all twelve road vehicle types for nonempty wheel
geometry, scale-correct rolling, reverse, stopping, independent instance state
and front-only steering. It also renders the fleet for visual inspection.
