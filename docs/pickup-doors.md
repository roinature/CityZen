# Chevrolet pickup doors and driver

The Chevrolet crew cab has four independently opening doors. Stand beside a stopped pickup and press **F**, or tap **Car door**, to operate the nearest front or rear door. **E** automatically opens the nearest front door, moves the same player character into the driving seat and closes the doors. Exiting reverses the motion and returns the same mesh and skeleton to walking.

The pickup waits until entry has finished and its doors have shut before moving. Animation also works while the city clock is paused. The occupied instance uses clear windows; its ordinary glass returns when parked. Open or moving doors are drawn individually, while closed vehicles use the normal traffic batches. These visual doors do not add separate collision shapes.

The derived asset adds a two-row cabin with front bucket seats, a rear bench, headrests, dashboard, steering wheel, console and inner door cards. Opaque backing faces behind the original windows now use the glass material, preserving their geometry and the surrounding frames and seals. All original exterior surfaces remain; the cargo bed, tyres and running gear stay fixed. The original `pickup.glb` remains available unchanged.

`VehicleCabins.ts` defines both rows of hinges and handles, the doorway and the driving seat. The player reclines slightly to fit the cab while keeping their head facing forward. Both the source and the interactive derivative retain Artie61's attribution and the supplied CC BY 3.0 license.

Rebuild:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 --python scripts/rig-pickup-doors.py
```

Validation with Vite running:

```sh
node scripts/check-pickup-doors.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-imported-car-fleet.mjs
```

The browser check exercises keyboard and touch controls, each rear door independently, automatic entry and exit, head clearance, driver visibility through the side glass, the same player skeleton, driving, parking and re-entry. Asset tests verify glass and paint on all four doors while tyres and bed stay fixed. The rebuild checks surface-area conservation; an exported-asset audit preserves original material surface areas within floating-point precision, grouping trim and glass to account for the intentional window-backing reassignment.
