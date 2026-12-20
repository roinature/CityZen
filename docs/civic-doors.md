# Civic doors

The Honda Civic hatchback has two independently hinged front doors. While walking beside a stopped Civic, press **F** or tap **Car door** to open or close the door on that side. The nearby hint changes between “open” and “close.”

**E** opens the approached door before entering. The door closes behind the player, and throttle waits until both doors shut. **E**, **Get out**, and the HUD **Exit car** button open the driver's door before switching to walking, then close it automatically. The original traffic car stays parked and can be entered again. Walking away during entry cancels boarding. Other vehicle models retain their existing behavior.

Door animation uses real frame time and works with the city clock paused. Traffic stays stopped while a pedestrian has its door open. Cars with open or moving doors temporarily leave the static instance batches; closed cars rejoin them. Door panels are visual and do not add separate collision shapes.

`client/public/models/civic/civic-doors.glb` is derived from the original `civic.glb`, which remains unchanged. The generated asset separates the door skins, glass and mirrors along the door seams and adds a simple cabin and inner door panels. Geometry and materials stay shared between cars; hinges and animation state belong to each instance. Attribution and the original CC BY-NC-SA 4.0 license apply to the derived asset.

Rebuild with Blender:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/rig-civic-doors.py
```

Validation:

```sh
node --experimental-transform-types --no-warnings --test client/tests/vehicleDoors.test.ts client/tests/carTakeover.test.ts client/tests/carBatches.test.ts client/tests/carDriving.test.ts
# With Vite running:
node scripts/check-civic-doors.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-car-takeover.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-imported-car-fleet.mjs
```

The Civic browser check uses a temporary city in an isolated context. It exercises keyboard and touch operation, both doors, automatic entry/exit, driving, parking, re-entry and the HUD exit button while the simulation is paused.
