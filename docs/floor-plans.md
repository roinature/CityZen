# Floor plans

A floor plan describes a building once and drives both its exterior and the floors you walk through in Explore mode. Plans cover the fire, police and health buildings, the schools and library, the government buildings (not the monument), the museum, art gallery, theater and concert hall, and the bus depot and train station. Plans live in [client/src/world/floorplans](../client/src/world/floorplans).

## Format

Coordinates are city cells from the centre of the lot, with the street on +Z. The public door turns to face a neighbouring street; oblong lots only turn to the two sides their plan fits.

| Field | Meaning |
|---|---|
| `wings` | Exterior blocks, each with a height multiple and facade style |
| `details` | Windowless exterior ornament such as columns, domes and clock faces |
| `annexes` | Covered ground built separately, such as a garage bay |
| `keepClear` | Ground that wings must not occupy, such as the vehicle corridor |
| `floors` | Storeys from the ground up, each with rooms, doors and props |
| `streetDoor` | The public entrance, on an outside +Z wall of the ground floor |
| `lift` | Lift panel position, the same on every floor |

All shapes are axis-aligned rectangles. A floor's outline is the union of its rooms, so L, U and other shapes need no extra data. Walls come from room edges; a door cuts an opening centred on a point of a wall. A wall between a `cell` and a `cellblock` room is drawn as bars, and a `yard` is painted as open sky.

## Transport buildings

The bus depot and train station are drawn by [ServiceModels.ts](../client/src/world/ServiceModels.ts), not `CityBuildings`. Their models call `planWings(...)` for the blocks, and `createServiceModel` attaches the public door. `details` are not drawn there. The station faces the way its track runs rather than the nearest road.

## Homes and offices

[zoneShapes.ts](../client/src/world/floorplans/zoneShapes.ts) holds L and U plans for houses, apartments and offices. About a third of eligible lots take one, chosen by lot position: gable and flat houses, medium-density apartments and high-density offices. Cottages, imported complexes and edited Pascal designs keep their own shape. The city scales the plan's wings to the lot, so exterior and interior share a shape but not exact dimensions.

## Adding a building

1. Write the plan next to [fireStation.ts](../client/src/world/floorplans/fireStation.ts), using the helpers in [kit.ts](../client/src/world/floorplans/kit.ts).
2. Register it in [index.ts](../client/src/world/floorplans/index.ts).
3. Return `planned(...)` for its type in `layoutServiceUnits` in [CityBuildings.ts](../client/src/world/CityBuildings.ts).
4. Run the tests. [floorPlan.test.ts](../client/tests/floorPlan.test.ts) validates every registered plan and walks into every room on every floor.

```bash
npm run build -w shared && node --experimental-transform-types --test shared/tests/*.test.ts client/tests/*.test.ts
```
