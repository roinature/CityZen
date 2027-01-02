# Wild West Frontier (1870s) — CityZen Culture DLC

Self-contained Year & Culture DLC pack for **CityZen** set on the 1870s American Frontier (`startYear: 1875`, currency `$`). Ships purely as data + assets (`pack.json`, 55 low-poly `.glb` models, and 11 custom toolbar icons) with zero hardcoded era branches in core code.

## Highlights
- **Simulation & Era Rules:** No modern sewage or electricity required, though a **Steam Dynamo House** can bring electric light to those who want it (`requiresPower: false`, `optionalPower: true`, `requiresSewage: false`, `requiresWater: true`), active **steam railroads** (`railTraffic: true`), road wagons & riverboats enabled, modern highways/airports/billboards/traffic signals disabled, pitched roofs with a 3-story frontier height cap, and custom timber gas street lanterns (`models/frontier-lamp.glb`).
- **Pack-Defined Identity:** 12 frontier town names (Tombstone, Deadwood, Dodge City, Silverton, etc.), custom Frontier street-name generator rules, warm timber/sandstone/ochre palette, western citizen clothing colors, 10 custom `.svg` icons, and a Frontier build toolbar.
- **Custom Low-Poly 3D Models:**
  - **4 Residential:** Homestead Log Cabin, False-Front Timber House, Adobe Rancher House, Frontier Bunkhouse
  - **4 Commercial & Industrial Zone:** General Store, Grand Saloon & Hotel, Livery & Blacksmith, Timber Sawmill
  - **12 Civic, Landmark, Waterworks & Park:** Frontier Bank & Town Hall, Sheriff's Office & Jail, Grand Saloon & Hotel, Mercantile & General Store, Territorial Courthouse & Assay Office, Frontier Clapboard Church, Gold Mine & Stamp Mill, Frontier Doctor & Apothecary, Volunteer Firehouse, Little Red Schoolhouse, Wooden Railroad Water Tower (`waterworksModels`), Windmill & Cattle Corral Park
  - **3 Railroad:** Timber Steam Depot (`trans_train_station`), Rail Freight Yard (`rail_freight_yard`), Steam Roundhouse (`rail_depot`)
  - **6 Period Vehicles:** Conestoga Covered Wagon, Concord Stagecoach (with brass coach lanterns), Freight Buckboard Wagon, Overland Mail Coach, Sheriff Patrol Buggy (`police`), Fire Barrel Pumper Wagon (`fire`)
  - **2 Trains (`trains`):** a wood-burning American 4-4-0 with its tender, drawing three day coaches (passenger and express) or three boxcars and a caboose (freight)
  - **3 River Vessels:** Mississippi Sternwheel Paddle Steamer, Frontier River Flatboat, and a supplied Trading Sloop (below)
  - **1 Street Furniture:** Frontier Timber Gas Street Lantern

## Build & Pack
```bash
# Regenerate the overland coach (needs Blender)
npm run dlc:coach-models

# Regenerate the other GLB models
node scripts/build-wild-west-models.mjs

# Rebuild homestead-cabin.glb from its .pipe file (needs Bob)
npm run dlc:wild-west-cabin

# Rebuild false-front-house.glb from its .pipe file (needs Bob)
npm run dlc:false-front-house

# Rebuild the ranch house, bunkhouse, general store, saloon hotel, blacksmith, sawmill, depot, freight
# yard, roundhouse and trains from their .pipe files (needs Bob); name one to build it alone: npm run dlc:wild-west-zones -- frontier-sawmill
npm run dlc:wild-west-zones

# Pack into a distributable PNG cart (dlc/wild-west/cityzen-culture-wild-west.cart.png)
npm run dlc:pack -- dlc/wild-west
```

## Model credits
- `homestead-cabin.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `models/homestead-cabin.pipe`, after the pack's earlier code-built cabin. `scripts/build-wild-west-cabin.mjs`
  joins its parts and draws its bark, shake and fieldstone pictures; nothing in it is third-party.
- `false-front-house.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `models/false-front-house.pipe` beside it. `scripts/build-false-front-house.mjs` joins its parts and draws its
  siding, board and shingle pictures; nothing in it is third-party.
- `rancher-house.glb`, `frontier-bunkhouse.glb`, `frontier-general-store.glb`, `frontier-saloon-hotel.glb`,
  `frontier-blacksmith.glb`, `frontier-sawmill.glb`, `frontier-train-station.glb`, `frontier-freight-yard.glb` and
  `steam-roundhouse.glb`, and the trains' `frontier-locomotive.glb`, `frontier-tender.glb`, `frontier-coach.glb`,
  `frontier-boxcar.glb` and `frontier-caboose.glb`: original work for CityZen, modelled with
  [Bob](https://github.com/bndrwe/bob) in the `.pipe` file beside each. `scripts/build-wild-west-zones.mjs` joins
  their parts and lays on the pictures drawn by `scripts/lib/frontier-pictures.mjs`; nothing in them is third-party.

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `trading-sloop` | Trading Sloop | wooden sailing ship 3d model.glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `spanish-mission` | Old Spanish Mission (`art_gallery`) | old cathedral 3d model.glb |

This is a Tripo GLB supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
