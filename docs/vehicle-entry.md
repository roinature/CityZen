# Walking to a door and sitting into a vehicle

**F** and **Car door** walk the explorer to the selected front or rear handle, turn them towards it, reach, and pull or push the door while keeping the same hand on the moving handle. **E** uses the same approach and opening sequence before boarding. The door stays shut during the approach and reach. Walking or jumping cancels the interaction; an interrupted pull releases the hinge back to its ordinary animation. Obstacles stop the approach.

Entry then steps to the sill, turns the player's back towards the cabin, and lowers the hips onto the seat with the knees and feet facing the street. Only after the hips are supported does the inside leg swing into the footwell, followed by the other leg. The torso turns forward and settles into the existing driving pose. Exiting reverses the seat and leg motion. Controls and the same character mesh and skeleton are retained throughout.

`VehicleCabins.ts` supplies exterior grip points for every supported door. `VehicleDoors.ts` transforms those points through the live hinge, instance scale and vehicle orientation. During a pull, the walker and hinge share a clock so the hand can follow the door, including the Cheetah's lifting doors. `CharacterCarPose.ts` solves the reaching arm with two-bone IK and a bent elbow. `CarEntryMotion.ts` separates pelvis placement from leg rotation; `CarTraveller.ts` keeps throttle held until entry and door closing finish.

This applies to the Civic, Cheetah, MINI Countryman, Ford Fiesta, Kansai Spirit and Chevrolet pickup. Existing vehicle rebuild scripts and source GLBs are unchanged.

Tests cover the approach at different vehicle orientations and on both sides, no early opening, continuous hand contact, cancellation, independent rear doors, hips-first seating, staggered legs and rotated/scaled arm IK. Each `scripts/check-*-doors.mjs` browser check also measures hand-to-handle distance, captures the held door and hips-first sitting stage, and checks entry, exit, re-entry, roof clearance and character identity.
