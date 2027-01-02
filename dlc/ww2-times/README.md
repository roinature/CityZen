# CityZen DLC: WW2 Times (World War II Home Front)

A Year & Culture DLC cart for CityZen set in **1939**.

## What's Included
- **Historical Calendar, Currency & Naming**:
  - Starts in `1939` (*World War II*), using `£` (Pound Sterling).
  - Wartime street names (`streetTheme: "ww2"` — *Victory Road*, *Spitfire Avenue*, *Bletchley Lane*, *Dover Parade*) and 16 home-front city names (*Coventry*, *Dover*, *Portsmouth*, *Plymouth*, *Bletchley*, *Scapa Flow*, etc.).
- **1940s Home-Front Simulation**: Full coal-fired power grid, water, sewage, steam rail, and wartime airfields (`requiresPower: true`, `requiresWater: true`, `requiresSewage: true`, `railTraffic: true`, `airTraffic: true`) while disabling post-war anachronisms (nuclear, solar, wind turbines, electrified rail, jumbo jetports, fire helicopters, stunt tracks).
- **32 Custom WW2 3D `.glb` Assets**:
  - **Residential (`exclusiveResidentialModels: true`)**: *1940s Brick Terrace Row*, *Wartime Brick Tenement*, *Nissen & Quonset Quarters*.
  - **Civic, Military & Landmarks (`14 BuildingType overrides`)**: *War Cabinet Hall*, *Allied War Room*, *Ministry of Information*, *Victory Cenotaph*, *Chain Home Radar Station*, *Parade Ground & Barracks*, *Military Field Hospital*, *War Memorial Cemetery*, *Military Police Post*, *AFS Fire & Air-Raid Station*, *USO / ENSA Variety Hall*, *Codebreaking & Cipher Manor*, *Victory Garden & Shelter* (with tethered barrage balloon), *Naval Supply Dock*.
  - **Road & Service Vehicles (`exclusiveVehicles: true` — 12 vehicles, all 6 service fleets covered)**: *Willys 4x4 Military Jeep*, *2.5-Ton Military Cargo Truck*, *1940s Civilian Sedan*, *M4 Sherman Medium Tank*, *M3 Armored Half-Track*, *Allied Command Staff Car*, *Military Police Patrol Car*, *AFS Pump Fire Engine*, *Military Field Ambulance*, *Wartime Salvage Lorry*, *1940s Utility Double-Decker*, *1940s London Black Cab*.
  - **Maritime Vessels (`exclusiveBoats: true`)**: *WW2 Liberty Cargo Ship* & *Naval Patrol Corvette*, and a supplied *Coastal Submarine* (below).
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

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `midget-submarine` | Coastal Submarine | submarine 3d model (2).glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Player-operated vehicle weapons

The uploaded assault gun and M4 Sherman fire cannon shells. The M3 Half-Track has a swivelling mounted gun that fires bullets. The modern M1 Abrams uses the same cannon controls. Right mouse or Ctrl raises the sight; left mouse or Q fires. Mouse movement aims while sighted; steer the vehicle for targets beyond the gun's traverse. The on-screen Sights and Fire buttons support touch input.

Cannon shells travel through the scene with gravity, collide with vehicles, pedestrians, terrain and walls, and create a local blast with flash and smoke. The cannon reloads automatically between shots. Mounted guns fire automatic bullet tracers through the existing rifle ballistics. Vehicle weapons do not consume the explorer's personal rifle ammunition. Ordinary cars stay unarmed. Vehicle weapon effects follow the existing local Explore combat simulation.

DLC vehicles can declare `"weapon": "cannon"` or `"weapon": "machine-gun"` in `pack.json`. The vehicle weapons controller handles the mount, sight, firing cadence and controls; vehicle ordnance handles shell flight and impact effects.

## Moving turrets and gun elevation

While aiming, mouse movement now turns the Sherman and Abrams turrets through a full circle and elevates/depresses their barrels. The uploaded assault gun keeps its fixed casemate; its existing textured gun traverses within the mount and moves vertically. The sight, shell spawn and muzzle flash are taken from the same moving muzzle node, including when the vehicle is tilted on a slope. Guns retain their last pose when the driver gets out.

The imported military vehicle and Abrams preserve their original triangles and texture coordinates, split into shared hull, turret and barrel parts. `node scripts/rig-tank-guns.mjs` installs the imported rigs; both importers retain this step on rebuild. Rebuild the authored Sherman alone with `node scripts/build-ww2-models.mjs sherman-tank.glb`.

## Cannon recoil, muzzle flash and smoke

Firing retracts the barrel along its current aimed axis and returns it smoothly over 0.62 seconds. The turret and elevation hinge keep their aim. Shells and muzzle effects originate at the extended tip at the instant of firing; the barrel then recoils. A brief directional flash lights the muzzle, followed by detached smoke that drifts forward, rises and fades. The recoil resets when leaving a vehicle. All three rigged cannons use the same effect; mounted bullets retain their existing smaller firing effects.

Cannon shells detonate on contact with ground, buildings, and vehicles. Direct hits inflict heavy vehicle damage; nearby vehicles take splash damage, blocked by walls. Buildings retain accumulated blast damage in the city save and show debris and an integrity bar. At 65% damage they catch fire; after 45 combat seconds without suppression they visibly collapse over 1.6 seconds, leaving dust and temporary rubble. A lethal hit shortens the burning phase to at most 1.2 seconds. The authoritative footprint and utilities clear when collapse finishes, without a demolition refund. Burning progress survives saves and continues while town growth rests during exploration. Mounted machine guns retain the bullet path.

Other vehicles ignite at 75% damage, stop, and detonate after 3.5 seconds (0.65 seconds at maximum damage). Detonations inflict secondary blast damage and can ignite nearby damaged vehicles. Burned-out vehicles remain as charred, undriveable wrecks until normal towing cleanup; repairing below the fire threshold before detonation extinguishes the fire.

Shell fires automatically create fire-service dispatch calls, including in nearby owned towns. Engines need a road route and spare fleet capacity. Arrival grants a bounded 24-second window for firefighters to deploy, use their hoses, and complete the normal 6–10 seconds of work. Suppression removes the fire and leaves 60% structural damage, so the saved building remains vulnerable. Additional lethal hits can overwhelm the response, and a collapse already in progress cannot be reversed. Dispatch, fire timers and crew work continue while town growth rests during exploration.

Tracked assault guns, Sherman tanks, half-tracks and Abrams tanks receive no added road headlights, tail/brake lamps, indicators, or projected light beams. The imported assault gun’s flat source pads beneath the curved track ends are trimmed when loaded; the circulating tread links remain animated. On-foot collision uses the hull and tracks independently of turret aim.

Driven tanks leave two rows of ground-fixed tread-shoe impressions using the belt width, spacing and pitch. Each belt measures its own travelled arc, including turns and reverse travel. Soil gets darker pressure impressions and soft-ground deformation; roads and paved lots get subtler scuffs without changing their height. Marks avoid water and sidewalks, stop while airborne, do not bridge teleports, and persist with the existing per-town ground-contact save.
