# Kansai Spirit cab doors and driver

The Kansai Spirit has two independently opening front cab doors. Stand beside a stopped van's cab and press **F**, or tap **Car door**, to operate the nearest door. **E** opens the door before the same player character enters and settles into the raised driving seat. Exiting reverses this motion and returns the same mesh and skeleton to walking.

The van waits until entry has finished and both doors have shut before moving. Animation works while the city clock is paused. The occupied instance uses clear windows; its ordinary glass returns when parked. Open or moving doors are drawn individually, while closed vehicles use the normal traffic batches. These are visual doors and do not add separate collision shapes. Rear cargo panels are unchanged.

The original traffic conversion removed the interior. The derived asset adds front seats, dashboard, steering wheel, inner door panels, a partition and floors behind the retained exterior. The concave cab-door outlines follow the fixed front wheel arches; tyres and running gear stay on the van. Original UVs, weathering, decals and all five embedded textures remain intact.

`VehicleCabins.ts` provides the forward cab hinge, handle centre, doorway and raised seat location. The original `kansai-spirit.glb` and its existing attribution/license notes are unchanged.

Rebuild:

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 --python scripts/rig-kansai-doors.py
```

Validation with Vite running:

```sh
node scripts/check-kansai-doors.mjs
PLAYWRIGHT_MODULE=playwright-core node scripts/check-imported-car-fleet.mjs
```

The browser check exercises keyboard/touch door controls, entry and exit from either cab door, head clearance, the same player skeleton, driving, parking and re-entry. The asset test checks that glass and textured panels follow both hinges while tyre geometry stays fixed. Material surface-area inspection verifies preservation of the original exterior through the concave split.
