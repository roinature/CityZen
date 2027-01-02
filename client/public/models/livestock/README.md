# Livestock

The brown cow, sheep, pig, horse, donkey and camel on the pastures of culture packs (`farmAnimals` in a `pack.json`),
drawn by `client/src/world/GrazingAnimals.ts`. The horse also grazes on every other town's horse farms.

Sources: `Brown Cow.fbx` (264k triangles), `Sheep Low Poly.obj` (1.6 million), `DomesticPig_Male_Lowpoly.obj`,
`horse-v1.6.0.6.fbx`, `Donkey Low Poly.fbx` (468k) and `Realistic Camel.fbx` (923k), and `medieval wagonFBX.fbx` for the
coaches of the Medieval Europe and Wild West packs. None has a rig. Their origin and licence are not recorded yet;
settle them before these assets ship. The sources are not in Git: unzip them into `client/assets-src/livestock`.

`npm run models:livestock` (`scripts/build-livestock.py`, in Blender) simplifies each to 3,000 to 4,600 triangles. An animal
faces +X, stands at Y=0 and is normalized to one unit long. The base shape is the standing animal, followed by eight
equally spaced walk frames and one grazing pose, as in the dairy cow. The cow, donkey and camel keep a 512 px colour map.
The horse, pig and sheep came without their textures, so the script paints them in vertex colours, and it models the mane
and tail the horse lacks. The horse is painted pale for the coats in `GrazingAnimals.ts` to tint.

`elephant.glb`, in `dlc/ancient-india/parts`, has no outside source: `npm run models:elephant` (`scripts/build-elephant.py`, in Blender) sculpts and paints it.
Its walk moves one foot at a time, its last pose raises the trunk instead of grazing, and a second mesh, `caparison`, is its
festival cloth and howdah. It walks in the Festival Arena of the Ancient India pack (`client/src/world/FestivalArena.ts`).

`npm run dlc:coach-models` (`scripts/build-coach.py`) builds the coaches.

The horse also draws the carts and chariots of the Age of Pyramids pack (`npm run dlc:egypt-carts`), so its licence covers those too.
The horse and the cow (with horns, as an ox) also draw the vehicles of the Ancient Greece pack (`npm run dlc:greek-vehicles`).
The camel draws the Age of Pyramids pack's caravan wagon, and can be ridden: `client/src/world/explore/Mounts.ts` gives it bones and tack.
