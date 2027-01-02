# Medieval Europe (1200) — CityZen Culture DLC

Self-contained High Middle Ages era & culture pack (`id: "medieval-europe"`, `startYear: 1200`, currency `£`) requiring zero core-code branches.

## Highlights
- **Simulation & Era Rules:** No electrical grid or modern sewage required (`requiresPower: false`, `requiresSewage: false`, `requiresWater: true`), road carts & river/sea cogs enabled, modern highways/railways/airports/billboards/traffic signals disabled, pitched roofs with a 3-story medieval height cap, and custom wrought-iron street torch brackets (`models/medieval-torch-lamp.glb`).
- **Pack-Defined Identity:** 12 historic medieval European town names (Camelot, York, Canterbury, Bruges, Nuremberg, Carcassonne, etc.), custom medieval street-name generator rules, weathered limestone/dark oak/slate/thatch/heraldic palette, medieval citizen clothing colors, 10 custom `.svg` icons, and a Realm & Crown build toolbar.
- **3D Models:**
  - **11 Residential:** Thatched Peasant Cottage, Half-Timbered Townhouse, Merchant Guildhouse, Noble Stone Manor, and seven detailed Tripo houses (below)
  - **7 Shops & Workshops:** Half-Timbered Shop, Guild Market Hall, Gothic Merchant Hall, Blacksmith & Cooperage, Timber Storehouse, Stone Windmill & Granary, Stone Tower Mill
  - **12 Civic, Landmark, Waterworks & Park:** Stone Keep & Curtain Castle (`gov_city_hall`), Gothic Stone Cathedral (`tour_landmark`), Guild Market Hall & Cross (`tour_stadium`), Town Watch Gatehouse (`police_station` / `police_hq`), Coaching Inn & Tavern (`art_theater`), Guildhall & Magistrate's Court (`gov_courthouse`), Cloistered Abbey & Scriptorium (`tour_museum`), Abbey Infirmary & Hospitium (`health_hospital` / `health_clinic`), Bucket-Brigade Bellhouse (`fire_station` / `fire_hq`), Cathedral Choir School (`edu_elementary` / `edu_university`), Stone Conduit Tower & Covered Wellhead (`waterworksModels`), Jousting Tilt-Yard & Green (`park`)
  - **6 Period Vehicles:** Medieval Ox Cart, Gilded Noble Carriage (`hasLights: true`), Timber Hay Wagon, Travelling Coach, Town Watch Patrol Cart (`police`, `hasLights: true`), Fire Water-Barrel Cart (`fire`)
  - **3 Maritime Vessels:** Hanseatic Medieval Cog, Medieval River Cargo Barge, and a supplied carrack (below)
  - **1 Street Furniture:** Wrought-Iron Medieval Torch Lantern

## Build & Pack
```bash
# Regenerate the travelling coach (needs Blender)
npm run dlc:coach-models

# Regenerate only the Thatched Peasant Cottage (Bob CLI required)
bob eval -q --scene --out dlc/medieval-europe/models/thatched-cottage.glb dlc/medieval-europe/models/thatched-cottage.pipe

# Regenerate the code-built GLB models (uses Bob for the cottage)
node scripts/build-medieval-models.mjs

# Pack into a distributable PNG cart (dlc/medieval-europe/cityzen-culture-medieval-europe.cart.png)
npm run dlc:pack -- dlc/medieval-europe
```

## Half-Timbered Townhouse

The townhouse is original CityZen procedural geometry, refined with Bob. Its editable source is `models/half-timber-house.pipe`. It retains the 19 × 19 plot, ground origin, +Z entrance, and `med-half-timber-house` parent. No external assets were added.

```bash
bob eval -q --scene --out dlc/medieval-europe/models/half-timber-house.glb dlc/medieval-europe/models/half-timber-house.pipe
npm run dlc:pack -- dlc/medieval-europe
```

## Tripo buildings

Twelve buildings come from Tripo GLBs supplied by the user in `Downloads/buildings`; the originals (0.5 to 65 MB each) stay outside the repository. Creator and license information was not included with them, and no third-party license or public-domain status is asserted here.

| Model | Source file | Used for |
|---|---|---|
| `gabled-stone-house` | medieval house 3d model.glb | Homes |
| `slate-half-timbered-house` | medieval half-timbered house 3d model.glb | Homes |
| `jettied-townhouse` | timber-framed house 3d model.glb | Homes |
| `yeoman-hall-house` | tudor-style house 3d model.glb | Homes |
| `twin-gabled-house` | medieval building 3d model.glb | Homes |
| `stepped-gable-house` | old house 3d model.glb | Homes |
| `alpine-stone-house` | rustic stone house 3d model.glb | Homes |
| `gothic-merchant-hall` | gothic building 3d model.glb | Shops |
| `timber-storehouse` | Harbor Cargo Warehouse – Free 3D Asset.glb | Workshops |
| `tower-windmill` | stone windmill 3d model.glb | Workshops |
| `aldermens-guildhall` | medieval stone house 3d model.glb | `gov_courthouse` |
| `royal-hill-castle` | medieval castle 3d model.glb | `gov_parliament` |

`scripts/lib/tripoCars.mjs` sets each one's heading, height and plot. The importer joins the parts into one mesh with one 1024-pixel WebP atlas and simplifies it to about 15,000 to 25,000 triangles. The castle and the four exported in many parts (gabled stone house, jettied townhouse, yeoman hall house, tower mill) get 32,000 and 2048 pixels, or they blur at street level. The windmill's sails are fused and do not turn.

```bash
node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/buildings [id ...]
npm run dlc:pack -- dlc/medieval-europe

# Build a quarter of them in the browser (needs a running Vite server)
node scripts/check-dlc-tripo-buildings.mjs medieval-europe
```

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `crusader-carrack` | St George Merchantman | wooden sailboat 3d model (1).glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `gothic-cathedral` | Gothic Stone Cathedral (`tour_landmark`) | gothic cathedral 3d model (2).glb |
| `cathedral-school` | Cathedral Choir School (`edu_elementary`) | gothic cathedral 3d model.glb |
| `pilgrim-cathedral` | Pilgrim Cathedral (`art_concert_hall`) | cathedral 3d model.glb |
| `royal-chapel` | Royal Chapel (`art_gallery`) | gothic cathedral 3d model (1).glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. `cathedral-school`, `pilgrim-cathedral` and `royal-chapel` are three cuts of the same cathedral. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers | stone wall 3d model (2).glb |
| Gate over a one-cell road, without its wings | medieval gatehouse 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Army weapons

The field ballista, longsword and spear are listed under `extras.parts`, and the game's armies carry them (`client/src/world/ArmyRenderer.ts`).

```text
Field ballista
Source: "ballista weapon 3d model_Clone1.glb", generated with Tripo and supplied by the project owner.
Changes: simplified from 11,229 to 11,229 triangles;
turned, scaled and re-centred for the game; 1024 px WebP textures; Draco-compressed.
Built by scripts/import-tripo-weapons.mjs.
Knightly longsword
Source: "elegant longsword 3d model.glb", generated with Tripo and supplied by the project owner.
Changes: simplified from 123,308 to 7,000 triangles;
turned, scaled and re-centred for the game; 512 px WebP textures; Draco-compressed.
Built by scripts/import-tripo-weapons.mjs.
Infantry spear
Source: "spear weapon 3d model.glb", generated with Tripo and supplied by the project owner.
Changes: simplified from 1,418 to 1,418 triangles;
turned, scaled and re-centred for the game; 512 px WebP textures; Draco-compressed.
Built by scripts/import-tripo-weapons.mjs.
```
