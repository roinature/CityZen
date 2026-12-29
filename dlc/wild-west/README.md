# Wild West Frontier (1870s) — CityZen Culture DLC

Self-contained Year & Culture DLC pack for **CityZen** set on the 1870s American Frontier (`startYear: 1875`, currency `$`). Ships purely as data + assets (`pack.json`, 24 low-poly `.glb` models, and 10 custom `.svg` toolbar icons) with zero hardcoded era branches in core code.

## Highlights
- **Simulation & Era Rules:** No electrical grid or modern sewage required (`requiresPower: false`, `requiresSewage: false`, `requiresWater: true`), active **steam railroads** (`railTraffic: true`), road wagons & riverboats enabled, modern highways/airports/billboards/traffic signals disabled, pitched roofs with a 3-story frontier height cap, and custom timber gas street lanterns (`models/frontier-lamp.glb`).
- **Pack-Defined Identity:** 12 frontier town names (Tombstone, Deadwood, Dodge City, Silverton, etc.), custom Frontier street-name generator rules, warm timber/sandstone/ochre palette, western citizen clothing colors, 10 custom `.svg` icons, and a Frontier build toolbar.
- **24 Custom Low-Poly 3D Models:**
  - **4 Residential:** Homestead Log Cabin, False-Front Timber House, Adobe Rancher House, Frontier Bunkhouse
  - **12 Civic, Landmark, Waterworks & Park:** Frontier Bank & Town Hall, Sheriff's Office & Jail, Grand Saloon & Hotel, Mercantile & General Store, Territorial Courthouse & Assay Office, Frontier Clapboard Church, Gold Mine & Stamp Mill, Frontier Doctor & Apothecary, Volunteer Firehouse, Little Red Schoolhouse, Wooden Railroad Water Tower (`waterworksModels`), Windmill & Cattle Corral Park
  - **6 Period Vehicles:** Conestoga Covered Wagon, Concord Stagecoach (with brass coach lanterns), Freight Buckboard Wagon, Overland Mail Coach, Sheriff Patrol Buggy (`police`), Fire Barrel Pumper Wagon (`fire`)
  - **2 River Vessels:** Mississippi Sternwheel Paddle Steamer, Frontier River Flatboat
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
