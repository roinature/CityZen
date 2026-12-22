# PolyPixel street kit

Street props and a brick corner building converted from PolyPixel's `Freebie_01` urban kit. Its licence is not
recorded yet (see `ATTRIBUTION.txt`); settle it before these assets ship.

The source is not in Git: keep the kit's `Models/FBX` and `Textures` folders at
`client/assets-src/polypixel-freebie-01/FBX` and `client/assets-src/polypixel-freebie-01/Textures`.
`npm run models:polypixel-street` (`scripts/build-polypixel-street.py`, in Blender) rebuilds every file below;
add `-- --preview <directory>` to render each one as well.

| File | Kit piece | Use in the game |
| --- | --- | --- |
| `newspaper-box.glb` | `NewspaperBox` LOD1 | At the kerb outside shops (`SidewalkProps.ts`) |
| `sandwich-board.glb` | `Sign` LOD0 | By shop fronts (`SidewalkProps.ts`) |
| `../brick-block/brick-block.glb` | `Building_LevelModularShell_*`, `Awning_Large` | A 2×2 medium-density residential complex (`ResidentialModels.ts`) |
| `bus-shelter.glb` | `BusStop` LOD1 | Model gallery only |
| `fire-hydrant.glb` | `FireHydrant` LOD2 | Model gallery only |
| `street-tree.glb` | `Tree` LOD1 | Model gallery only |
| `manhole-cover.glb` | `Manhole` LOD0 | Model gallery only; the road surface draws its own |
| `sewer-grate.glb` | `SewerGrate` | Model gallery only; the road surface draws its own |

Props are in metres, stand on Y=0 centred on the origin, and face glTF +Z toward the road: the newspaper box
opens onto the sidewalk and the sandwich board reads along it. `StreetFurniture.ts` places them at the bus
shelter's scale. The kit's sidewalk tiles, interior walls and loose facade modules are not converted: the game
draws its own paving, and the facade modules are already assembled in the shell levels.
