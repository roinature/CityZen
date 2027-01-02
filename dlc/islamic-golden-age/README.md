# Islamic Golden Age

Connect markets, workshops, care and scholarship in an Abbasid-inspired river city.

Start: 830 CE. Includes 4 original procedural GLB buildings, 8 missions, 2 scenarios, 8 sourced Chronicle facts and 8 story events.

Regenerate: `node scripts/build-six-history-dlcs.mjs`. Pack: `npm run dlc:pack -- dlc/islamic-golden-age`.

## Homes, shops and workshops

Eight original zone buildings: Court House, Terrace House, Palm Farm, Samarra Mansion, Suq Shops, Merchants' Khan, Paper Works, and Glass and Pottery Works. Their editable Bob sources are in `scripts/abbasid`. Rebuild them with `npm run dlc:abbasid-zones`.

## Supplied model

`models/blue-dome-gate.glb`, the landmark, is a Tripo GLB supplied by the user as `Downloads/buildings/ornate arch gateway 3d model.glb` and prepared by `scripts/import-tripo-cars.mjs`. It is an imagined gate, not a reconstruction. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `lateen-fishing-boat` | Lateen Fishing Boat | wooden sailboat 3d model.glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied temples

| Model | Used for | Supplied file |
| --- | --- | --- |
| `brick-ziggurat` | Ancient Ziggurat (`art_gallery`) | ziggurat temple 3d model.glb |
| `cone-domed-shrine` | Cone-Domed Shrine (`health_cemetery`) | temple 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/temples` and prepared by `scripts/import-tripo-cars.mjs`, as listed in `scripts/lib/tripoTemples.mjs`. The shrine is modelled on Lalish, whose cones are later than 830. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, the deck over wide roads, and the towers | desert fortress wall 3d model.glb |
| Gate over a one-cell road, without its floor, doors and side walls | desert fortress gate 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
