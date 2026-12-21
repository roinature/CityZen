# MINI Countryman doors and driver

The MINI has four independently opening side doors. Stand beside a stopped car and press **F**, or tap **Car door**, to open or close the nearest front or rear door. **E** opens a front door for the player to enter the front seat, with the same character bending into the taller cabin and settling into an upright driving pose. Exiting reverses the motion on the occupied side and returns the same character to walking.

Rear doors are manual open/close interactions; they do not start a rear passenger mode. Boarding automatically closes any open passenger doors, including the rear doors. Movement waits until the entry animation has finished and all four doors have shut. Animation works with the city clock paused. Open doors leave the traffic instance batches and closed doors rejoin them. The panels are visual and do not add separate collision shapes.

`VehicleCabins.ts` defines the MINI's two hinge positions, handle centres, seat, glass and doorway. The shared rig identifies each door by side and row; automatic driver entry continues to use the front row. Only the occupied instance uses transparent glass, and its ordinary material is restored when parked.

The original `mini-countryman.glb` is unchanged. `mini-countryman-doors.glb` separates the four door panels, windows, handles and front mirrors, preserves their UVs and embedded textures, and adds a two-row cabin and inner door panels. The original CC BY 4.0 attribution also applies to this derived asset.

Rebuild:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/rig-mini-doors.py
```

Validation with Vite running:

```sh
node scripts/check-mini-doors.mjs
node scripts/check-civic-doors.mjs
node scripts/check-cheetah-doors.mjs
```

The shared browser checks cover keyboard and touch controls, front-seat entry/exit from both sides, seated pose and head clearance, retaining the same player skeleton, and waiting for entry to finish before driving. The MINI check also operates both rear doors independently and enters with a rear door left open to verify automatic closure. Tests use isolated contexts and a temporary city.
