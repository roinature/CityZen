# CityZen passenger ferry

- `passenger-ferry.pipe`: editable Bob source, in game units and Z-up.
- `passenger-ferry.glb`: 8 meshes, one flat PBR material each, 6,340 triangles, no textures. Y-up, bow toward +X, base at Y=0.
- `preview.png`: Bob render.

0.965 long, 0.285 wide, 0.279 tall in game units. `client/src/world/PassengerFerry.ts` loads it; the code-built ferry in `BoatManager.ts` stands in until then. The game swaps the `dark_panes` material for the fleet's night-lit window material, so keep that name.

Players walk aboard at the ferry terminal: the starboard gate, aft deck, stair and sun deck are collision surfaces in `client/src/world/FerryDecks.ts`. Change the two together.

Regenerate from this directory:

```sh
bob eval passenger-ferry.pipe -q --scene --out passenger-ferry.glb
bob eval passenger-ferry.pipe -q --render preview.png
```
