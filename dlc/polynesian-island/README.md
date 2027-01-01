# Polynesian Island — Wayfinder Age (1350)

A self-contained CityZen culture DLC pack. Found a tropical Pacific island village of thatched palm hales on stilts, a terraced basalt marae council hall, a moai sanctuary, luau pavilions, palm and tiki groves, bamboo carts, and double-hulled voyaging catamarans and outrigger canoes on the turquoise lagoon.

## Contents
- **Pack-Defined Identity:** 12 Polynesian/Pacific town names (Hawaiki, Raiatea, Bora Lagoon, Te Moana, Kororareka, Nuku'alofa, Rapa Nui, Savai'i, Huahine, Tahiti Nui, Aitutaki, Mangareva), custom island street-name rules (`Lagoon Way`, `Coral Shore`, `Tiki Cove`, `Starpath Trail`, ...), golden palm-thatch / koa / coral-limestone / basalt palette with turquoise and hibiscus accents, tapa, coral, teal and ochre citizen clothing colors, shell-trade currency `◈`, 10 custom Polynesian `.svg` icons, and an **Atoll & Lagoon** build toolbar.
- **Pre-industrial island rules:** no power or sewage requirement, no road markings, traffic signals, rail, air traffic, or billboards; docks and harbors stay open for canoes; modern highways, rail, airports, and power plants are disabled. Streets are lit by the custom tiki torch lamp, and waterworks use the bamboo/basalt rainwater cistern.
- **24 Custom Low-Poly 3D Models:**
  - **4 Residential:** Palm Hale, Lagoon Stilt House, Chief Long Hale, Terraced Island Villa
  - **12 Civic, Landmark, Waterworks & Park:** Marae Council Hall (`gov_city_hall`), Moai Sanctuary (`tour_landmark`), Luau Pavilion (`art_theater`), Wayfinder House (`tour_museum`), Canoe Festival Arena (`tour_stadium`), Elders' Court (`gov_courthouse`), Warrior Watch Post (`police_station` / `police_hq`), Bucket Fire Hut (`fire_station` / `fire_hq`), Herbal Healer Hale (`health_hospital` / `health_clinic`), Navigator School (`edu_elementary` / `edu_university`), Rainwater Cistern (`waterworksModels`), Palm & Tiki Grove (`park`)
  - **5 Period Vehicles (`hasLights: false`):** Bamboo Handcart, Coconut Ox Cart, Tapa Trade Wagon, Guardian Patrol Cart (`police`), Water-Gourd Cart (`fire`)
  - **3 Maritime Vessels:** a supplied Crab-Claw Sailing Canoe (below), Voyaging Catamaran (double-hulled *waka hourua* with lashed deckhouse and twin crab-claw sails), Outrigger Canoe (carved koa *waka* with outrigger float and sail)
  - **1 Street Furniture:** Tiki Torch Lamp

## Build & Pack
```bash
# Regenerate all 24 GLB models
node scripts/build-polynesian-models.mjs

# Pack into a distributable PNG cart (dlc/polynesian-island/cityzen-culture-polynesian-island.cart.png)
npm run dlc:pack -- dlc/polynesian-island
```

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `crab-claw-canoe` | Crab-Claw Sailing Canoe | Vessel.glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
