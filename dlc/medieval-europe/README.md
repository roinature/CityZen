# Medieval Europe (1200) — CityZen Culture DLC

Self-contained High Middle Ages era & culture pack (`id: "medieval-europe"`, `startYear: 1200`, currency `£`) requiring zero core-code branches.

## Highlights
- **Simulation & Era Rules:** No electrical grid or modern sewage required (`requiresPower: false`, `requiresSewage: false`, `requiresWater: true`), road carts & river/sea cogs enabled, modern highways/railways/airports/billboards/traffic signals disabled, pitched roofs with a 3-story medieval height cap, and custom wrought-iron street torch brackets (`models/medieval-torch-lamp.glb`).
- **Pack-Defined Identity:** 12 historic medieval European town names (Camelot, York, Canterbury, Bruges, Nuremberg, Carcassonne, etc.), custom medieval street-name generator rules, weathered limestone/dark oak/slate/thatch/heraldic palette, medieval citizen clothing colors, 10 custom `.svg` icons, and a Realm & Crown build toolbar.
- **24 Custom Low-Poly 3D Models:**
  - **4 Residential:** Thatched Peasant Cottage, Half-Timbered Townhouse, Merchant Guildhouse, Noble Stone Manor
  - **12 Civic, Landmark, Waterworks & Park:** Stone Keep & Curtain Castle (`gov_city_hall`), Gothic Stone Cathedral (`tour_landmark`), Guild Market Hall & Cross (`tour_stadium`), Town Watch Gatehouse (`police_station` / `police_hq`), Coaching Inn & Tavern (`art_theater`), Guildhall & Magistrate's Court (`gov_courthouse`), Cloistered Abbey & Scriptorium (`tour_museum`), Abbey Infirmary & Hospitium (`health_hospital` / `health_clinic`), Bucket-Brigade Bellhouse (`fire_station` / `fire_hq`), Cathedral Choir School (`edu_elementary` / `edu_university`), Stone Conduit Tower & Covered Wellhead (`waterworksModels`), Jousting Tilt-Yard & Green (`park`)
  - **6 Period Vehicles:** Medieval Ox Cart, Gilded Noble Carriage (`hasLights: true`), Timber Hay Wagon, Travelling Coach, Town Watch Patrol Cart (`police`, `hasLights: true`), Fire Water-Barrel Cart (`fire`)
  - **2 Maritime Vessels:** Hanseatic Medieval Cog, Medieval River Cargo Barge
  - **1 Street Furniture:** Wrought-Iron Medieval Torch Lantern

## Build & Pack
```bash
# Regenerate the travelling coach (needs Blender)
npm run dlc:coach-models

# Regenerate all 24 GLB models
node scripts/build-medieval-models.mjs

# Pack into a distributable PNG cart (dlc/medieval-europe/cityzen-culture-medieval-europe.cart.png)
npm run dlc:pack -- dlc/medieval-europe
```
