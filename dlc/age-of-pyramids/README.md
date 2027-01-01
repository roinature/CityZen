# CityZen DLC: Age of Pyramids (Old Kingdom Egypt)

A Year & Culture DLC cart for CityZen set in **2560 BC**.

## What's Included
- **Historical Calendar, Currency & Naming**:
  - Starts in `2560 BC` (*Old Kingdom*), using `Db` (*Deben*).
  - Egyptian street names (`streetTheme: "egyptian"` — *Causeway of Ra*, *Avenue of Anubis*, *Way of Horus*, *Processional of Isis*) and 16 Old Kingdom city names (*Memphis*, *Giza*, *Saqqara*, *Heliopolis*, *Thebes*, *Abydos*, etc.).
- **Nile-Powered Simulation**: `requiresPower: false`, `requiresSewage: false`, `requiresWater: true` — cities thrive on underground Nile irrigation channels and water-lifting wheels (`waterWheels: true`) with no modern power grid or sewers.
- **25 Custom Egyptian 3D `.glb` Assets**:
  - **Residential (`exclusiveResidentialModels: true`)**: *Mudbrick Courtyard House*, *Scribe's Limestone Estate*, *Nomarch's Villa*.
  - **Monuments & Civic (`13 BuildingType overrides`)**: *Great Pyramid of Giza*, *Step Pyramid of Djoser*, *Great Sphinx & Obelisks*, *Royal Palace of Memphis*, *Hall of the Vizier*, *Hall of Ma'at*, *Sun Temple of Ra*, *House of Life (Per-Ankh)*, *Sanctuary of Imhotep*, *Royal Necropolis*, *Medjay Garrison*, *Nile Royal Quay*, *Nile Palm Oasis*.
  - **Road & Service Traffic (`exclusiveVehicles: true`)**: *Pharaoh's Solar Chariot*, *Pyramid Limestone Wagon*, *Nile Grain & Papyrus Cart*, *Desert Caravan Wagon* (drawn by a camel), *Medjay Patrol Chariot*, *Nile Water-Bearer Cart*, *Healer's Canopy Cart*.
  - **Nile Vessels (`exclusiveBoats: true`)**: *Royal Solar Barque* & *Nile Limestone & Reed Freighter*.
- **Camels**: they graze on horse farms with the donkeys and horses. In Explore, walk up to one and press E: it kneels for you to get on, paces instead of trotting, and tires far more slowly than a horse.
- **Desert Climate** (`"climate": "desert"`): sand and rock instead of meadow, date-palm groves and dry scrub, mostly clear skies with sandstorms, rare rain and no snow. The climate is saved with the towns founded in this era, so it stays if the DLC is removed.
- **Desert Limestone Skyline**: Low flat-roofed mudbrick/limestone skyline (`maxBuildingHeight: 1.25`, `pitchedRoofs: false`) so the Great Pyramids and gilded obelisks dominate the horizon.

## Toolbar icons

All 32 enabled building buttons have distinct 160 × 160 WebP icons. Select, clear tiles, and terrain also have Egyptian icons; category and service-group buttons reuse the matching era artwork. Refresh the visual audit with `npm run dlc:icon-report` after changing icons or toolbar mappings.

## Commands

```bash
npm run dlc:egypt-models   # Regenerate Egyptian .glb assets
npm run dlc:egypt-carts    # Rebuild the horse- and camel-drawn carts and chariots from their .pipe files (needs Bob)
npm run dlc:pack-egypt     # Pack dlc/age-of-pyramids/cityzen-culture-age-of-pyramids.cart.png
npm run dev                # Auto-mounts dlc/age-of-pyramids in the New City Era / DLC picker
```

## Model credits

- `egyptian-chariot.glb`, `medjay-chariot.glb`, `stone-sledge.glb`, `papyrus-cart.glb`, `nile-water-cart.glb`,
  `imhotep-litter.glb` and `camel-wagon.glb`: the vehicles and harness are original work for CityZen, modelled with
  [Bob](https://github.com/bndrwe/bob) in the `.pipe` files beside them (both chariots
  come from `egyptian-chariot.pipe`). **The horse is third-party work**: it is the game's
  farm horse (`client/public/models/livestock/horse.glb`, from `horse-v1.6.0.6.fbx`), with its eight walking frames.
  Its origin and licence are not recorded yet; settle them before this pack ships (see `client/public/models/livestock/README.md`).
  The camel of `camel-wagon.glb` is third-party work too: the pastures' camel (`livestock/camel.glb`, from `Realistic Camel.fbx`),
  with the same open question.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `winged-sun-temple` | Temple of the Winged Sun (`tour_museum`) | ancient temple 3d model (1).glb |
| `offering-chapel` | Offering Chapel (`art_gallery`) | ancient temple 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. Both are in the later style of the New Kingdom. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers, made from the wall's end | sandstone wall 3d model.glb |
| Gate over a one-cell road | sandstone gate 3d model.glb |

These are Tripo GLBs in `Downloads/walls`, the wall supplied by the user and the gate generated with Tripo Studio from the prompt in `WALL_GATES_TRIPO_HANDOFF.md`, prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
