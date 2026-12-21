# Ford Fiesta doors and driver

The three-door Fiesta Zetec S has two independently opening front side doors. Stand beside a stopped Fiesta and press **F**, or tap **Car door**, to operate the nearest door. **E** opens that door before the same player character bends into the cabin and settles into the driving seat. Exiting reverses the animation and returns the same mesh and skeleton to walking.

The car waits until entry is finished and both doors have closed before moving. Entry, exit and door controls also work with the city clock paused. The occupied instance uses clear glass so the seated player remains visible; ordinary glass returns when the car is parked. Closed cars use the normal traffic batches, while open or moving doors are drawn individually. Door panels are visual and do not add separate collision shapes.

The original Fiesta already contains its cabin, so its textured seats, dashboard, steering wheel, door cards, UVs and embedded images are retained. `fiesta-doors.glb` separates the existing side-door surfaces, glass, handles and mirrors. The original `fiesta.glb` is unchanged, and its existing attribution and license notes remain unchanged.

`VehicleCabins.ts` provides Fiesta-specific hinges, handle centre, doorway, seat height and the existing `fiesta-vidrios` glass material. The shared door and character controllers supply the animation.

Rebuild:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/rig-fiesta-doors.py
```

Validation with Vite running:

```sh
node scripts/check-fiesta-doors.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-imported-car-fleet.mjs
```

The browser check covers both doors, keyboard/touch controls, front-seat entry/exit from either side, head clearance, same-character continuity, driving, parking and re-entry. The asset check retains all eight embedded source images and verifies that each original material's surface area is conserved through the split.
