# CityZen car ferry

A double-ended roll-on/roll-off ferry. The folder and file names date from the small passenger ferry it replaced.

- `passenger-ferry.pipe`: editable Bob source, in game units (1 = 12 m) and Z-up.
- `passenger-ferry.glb`: 10 meshes, one flat PBR material each (8 materials), 11,084 triangles, no textures. Y-up, bow toward +X, base at Y=0, origin amidships.
- `preview.png`: Bob render.

3.76 long at the deck (3.93 over the raised ramps), 1.18 wide and 0.985 tall in game units: about 45 × 14 m. `client/src/world/PassengerFerry.ts` loads it; the code-built ferry in `BoatManager.ts` stands in until then.

The game relies on:

- the `dark_panes` material, swapped for the fleet's night-lit windows;
- the `bow_ramp` mesh, shown raised, hung from a hinge at x 1.84 and lowered onto the quay;
- the ship being the same turned half round about its middle: it sails away from a berth the other end first;
- the decks, stairs, rails, lanes and ramps, mirrored in `client/src/world/FerryDecks.ts`. Change the two together.

Regenerate from this directory:

```sh
bob eval passenger-ferry.pipe -q --scene --out passenger-ferry.glb
bob eval passenger-ferry.pipe -q --render preview.png
```
