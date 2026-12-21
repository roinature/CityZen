# Cheetah doors and driver

The Cheetah has two upward-opening doors. Stand beside a stopped car and press **F**, or tap **Car door**, to operate the nearest door independently. **E** opens that door before the same player character enters, ducks under the frame and settles into a low, reclined driving pose. Exiting reverses the motion through the occupied side and returns the same skeleton to walking.

Movement waits until entry is finished and both doors are shut. Animation also works while the city clock is paused. The occupied car uses clear windows; its original glass returns when parked. Open doors leave the traffic instance batches and closed doors rejoin them, just as with the Civic. The doors are visual and do not add separate collision shapes.

`VehicleCabins.ts` holds the model-specific hinge, seat, doorway, glass and recline settings. The shared door rig supports both the Civic's outward swing and the Cheetah's upward lift. The character's reclined lower back retains its hip anchors, so the hips stay on the seat while the torso fits below the roof.

The original `cheetah.glb` remains unchanged. `cheetah-doors.glb` separates the door panels, windows and mirrors, preserves source UVs and its embedded texture, and adds the two-seat cabin. The original CC BY 4.0 attribution also covers this derived asset.

Rebuild the asset:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/rig-cheetah-doors.py
```

Validate with Vite running:

```sh
node scripts/check-cheetah-doors.mjs
node scripts/check-civic-doors.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-cheetah-traffic.mjs
```

The browser checks operate both doors with keyboard and touch, enter and exit from both sides, verify that entry holds the car still, check the seated knee pose and head clearance, and retain the same player mesh and skeleton across handoffs. The checks use isolated contexts and a temporary city.
