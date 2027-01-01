# CityZen DLC: WW2 Times (World War II Home Front)

A Year & Culture DLC cart for CityZen set in **1939**.

## What's Included
- **Historical Calendar, Currency & Naming**:
  - Starts in `1939` (*World War II*), using `£` (Pound Sterling).
  - Wartime street names (`streetTheme: "ww2"` — *Victory Road*, *Spitfire Avenue*, *Bletchley Lane*, *Dover Parade*) and 16 home-front city names (*Coventry*, *Dover*, *Portsmouth*, *Plymouth*, *Bletchley*, *Scapa Flow*, etc.).
- **1940s Home-Front Simulation**: Full coal-fired power grid, water, sewage, steam rail, and wartime airfields (`requiresPower: true`, `requiresWater: true`, `requiresSewage: true`, `railTraffic: true`, `airTraffic: true`) while disabling post-war anachronisms (nuclear, solar, wind turbines, electrified rail, jumbo jetports, fire helicopters, stunt tracks).
- **31 Custom WW2 3D `.glb` Assets**:
  - **Residential (`exclusiveResidentialModels: true`)**: *1940s Brick Terrace Row*, *Wartime Brick Tenement*, *Nissen & Quonset Quarters*.
  - **Civic, Military & Landmarks (`14 BuildingType overrides`)**: *War Cabinet Hall*, *Allied War Room*, *Ministry of Information*, *Victory Cenotaph*, *Chain Home Radar Station*, *Parade Ground & Barracks*, *Military Field Hospital*, *War Memorial Cemetery*, *Military Police Post*, *AFS Fire & Air-Raid Station*, *USO / ENSA Variety Hall*, *Codebreaking & Cipher Manor*, *Victory Garden & Shelter* (with tethered barrage balloon), *Naval Supply Dock*.
  - **Road & Service Vehicles (`exclusiveVehicles: true` — 12 vehicles, all 6 service fleets covered)**: *Willys 4x4 Military Jeep*, *2.5-Ton Military Cargo Truck*, *1940s Civilian Sedan*, *M4 Sherman Medium Tank*, *M3 Armored Half-Track*, *Allied Command Staff Car*, *Military Police Patrol Car*, *AFS Pump Fire Engine*, *Military Field Ambulance*, *Wartime Salvage Lorry*, *1940s Utility Double-Decker*, *1940s London Black Cab*.
  - **Maritime Vessels (`exclusiveBoats: true`)**: *WW2 Liberty Cargo Ship* & *Naval Patrol Corvette*.
- **1940s Brick & Slate Skyline**: Pitched slate roofs (`pitchedRoofs: true`) and a mid-rise skyline cap (`maxBuildingHeight: 2.2`) in weathered brick, Portland stone, olive drab, and overcast soot tones.

## Commands

```bash
npm run dlc:ww2-models   # Regenerate WW2 .glb assets
npm run dlc:ww2-terrace  # Rebuild brick-terrace.glb from its .pipe file (needs Bob)
npm run dlc:ww2-tenement # Rebuild wartime-tenement.glb from its .pipe file (needs Bob)
npm run dlc:ww2-corvette # Rebuild patrol-corvette.glb from its .pipe file (needs Bob)
npm run dlc:ww2-cabinet-hall # Rebuild war-cabinet-hall.glb from its .pipe file (needs Bob)
npm run dlc:pack-ww2     # Pack dlc/ww2-times/cityzen-culture-ww2-times.cart.png
npm run dev              # Auto-mounts dlc/ww2-times in the New City Era / DLC picker
```

## Imported military vehicle

`military-vehicle.glb` is available in WWII ambient traffic and the vehicle shop as **Tracked Assault Gun** (£24,000). It uses a 6.2 m road length and the original embedded textures. The import reduces the user-provided Tripo export from 4,925,558 to 302,246 triangles and normalizes it to +X forward, +Y up.

Reimport from the original local file:

```bash
node --max-old-space-size=8192 scripts/import-tripo-vehicles.mjs "/path/to/military vehicle 3d model.glb" --ww2-military
npm run dlc:pack-ww2
```

## Model credits

- `brick-terrace.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `brick-terrace.pipe` beside it. `scripts/build-ww2-terrace.mjs` joins its parts and draws its brick and slate
  pictures; nothing in it is third-party.
- `patrol-corvette.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `patrol-corvette.pipe` beside it, after the general look of a wartime escort corvette.
  `scripts/build-ww2-corvette.mjs` builds it; nothing in it is third-party.
- `wartime-tenement.glb`: original work for CityZen, modelled with Bob in `wartime-tenement.pipe` beside it.
  `scripts/build-ww2-tenement.mjs` joins its parts and draws its brick picture; nothing in it is third-party.
- `war-cabinet-hall.glb`: original work for CityZen, modelled with Bob in `war-cabinet-hall.pipe` beside it.
  `scripts/build-ww2-cabinet-hall.mjs` joins its parts and draws its stone and slate pictures; nothing in it is
  third-party.

- `military-vehicle.glb`: user-provided Tripo export, imported from `military vehicle 3d model.glb`. Original textures and source provenance metadata are retained; no third-party authorship or license is inferred.

## Allied Motor Pool

The parking lot is an open paved yard with six marked bays. Its markings match the live parking layout; WWII Jeeps, civilian sedans and staff cars occupy the bays as real, boardable vehicles. The uploaded Tracked Assault Gun occupies a dedicated double-depth space in the last column at its full 6.2 m scale; the other bays retain passenger cars. Other heavy convoy vehicles stay in road traffic. Rebuild just this model with `node scripts/build-ww2-extra-models.mjs ww2-motor-pool.glb`, then repack the era.

## Detailed parking cars and moving wheels

The WWII Jeep, civilian sedan and staff car use detailed curved bodywork, individual treaded tires, steel rims, grille slats, headlamps, glazing, seats and steering wheels. Rebuild them with `node scripts/build-ww2-detailed-cars.mjs`; `dlc:ww2-models` also retains these replacements.

Their road wheels roll forward and backward with distance traveled, front wheels steer, and parked wheels stay still. The uploaded assault gun retains its original textured geometry and now has fourteen rotating textured wheel caps over the original closed mesh, preventing gaps at the generated wheel seams (345,702 triangles total). Each track now carries 108 animated steel links that circulate with signed travel and run at different speeds in turns. The original closed belt remains beneath them as a backing mesh. `node scripts/rig-ww2-military-vehicle.mjs` rigs a normalized military import; the Tripo importer also performs this step automatically.

Track paths are authored by `scripts/lib/rigWw2Tracks.mjs` in the imported model’s metadata. `VehicleTracks.ts` shares the link geometry between vehicles and animates the belts through the same movement callback as the wheels. Re-running `node scripts/rig-ww2-military-vehicle.mjs` updates the track metadata without rebuilding or replacing the original textures.
