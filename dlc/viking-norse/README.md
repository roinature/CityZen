# Viking Norse Coast (900) — CityZen Culture DLC

Self-contained Viking Age era & culture pack (`id: "viking-norse"`, `startYear: 900`, currency `kr`) requiring zero core-code branches.

## Highlights
- **Simulation & Era Rules:** No electrical grid or modern sewage required (`requiresPower: false`, `requiresSewage: false`, `requiresWater: true`), ox carts, sledges & fjord longships enabled, modern highways/railways/airports/billboards/road markings/traffic signals disabled, pitched roofs with a 3-story height cap, and custom carved timber fire-brazier street lamps (`models/norse-brazier-lamp.glb`).
- **Pack-Defined Identity:** 12 Norse/fjord town names (Kattegat, Hedeby, Birka, Kaupang, Jorvik, Nidaros, Skagen, Ribe, Tønsberg, Visby, Hrafnseyri, Fjordheim), custom Old Norse street-name generator rules (`Langskip Gate`, `Fjord Strand`, `Runestein Tun`, ...), weathered pine / tarred timber / turf / fjord slate palette with crimson & Nordic blue accents, wool-and-fur citizen clothing colors, 10 custom Nordic `.svg` icons, and a **Fjordhold** build toolbar.
- **24 Custom Low-Poly 3D Models:**
  - **4 Residential:** Turf Cottage, Timber Longhouse, Craftsman Hall, Hersir's Stead
  - **12 Civic, Landmark, Waterworks & Park:** Jarl's Great Hall (`gov_city_hall`), Stave Church (`tour_landmark`), Mead Hall (`art_theater`), Skald's Lodge (`tour_museum`), Thing Assembly (`tour_stadium`), Law Rock Hall (`gov_courthouse`), Huskarl Watchtower (`police_station` / `police_hq`), Bucket-Brigade Shed (`fire_station` / `fire_hq`), Healer's Hut (`health_hospital` / `health_clinic`), Rune School (`edu_elementary` / `edu_university`), Fjord Water Well (`waterworksModels`), Runestone Grove (`park`)
  - **5 Period Vehicles (`hasLights: false`):** Norse Ox Cart, Timber Sledge, Merchant Wagon, Huskarl Patrol Cart (`police`), Water-Cask Wagon (`fire`)
  - **3 Maritime Vessels:** a supplied Clinker Fishing Boat (below), Viking Longship (dragon prow, striped crimson/white sail, shields on the gunwales), Norse Knarr (cargo trader with ochre sail)
  - **1 Street Furniture:** Norse Brazier Lamp

## Build & Pack
```bash
# Regenerate all 24 GLB models
node scripts/build-viking-models.mjs

# Rebuild longship-harbor.glb from its .pipe file (needs Bob)
npm run dlc:longship-harbor

# Rebuild fjord-dock.glb from its .pipe file (needs Bob)
npm run dlc:fjord-dock

# Pack into a distributable PNG cart (dlc/viking-norse/cityzen-culture-viking-norse.cart.png)
npm run dlc:pack -- dlc/viking-norse
```

## Model credits
- `longship-harbor.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `models/longship-harbor.pipe`, after the pack's earlier code-built harbor. `scripts/build-longship-harbor.mjs`
  joins its parts and draws its board, turf and drystone pictures; nothing in it is third-party.
- `fjord-dock.glb`: original work for CityZen, modelled with [Bob](https://github.com/bndrwe/bob) in
  `models/fjord-dock.pipe`, after the pack's earlier code-built pier. `scripts/build-fjord-dock.mjs` joins its parts
  and draws its plank, board and turf pictures; nothing in it is third-party.

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `clinker-faering` | Clinker Fishing Boat | wooden sailboat 3d model (2).glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
