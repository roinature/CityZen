# Second Temple Days

Rebuild Jerusalem and support residents, craftspeople, merchants and pilgrims in the early Second Temple era.

Start: 520 BCE. Includes 4 original procedural GLB buildings, 8 missions, 2 scenarios, 8 sourced Chronicle facts and 11 story events.

Regenerate: `node scripts/build-six-history-dlcs.mjs`. Pack: `npm run dlc:pack -- dlc/second-temple-days`.

## Homes, shops and workshops

Eight zone buildings shared with the other Judea and Israel packs, in this pack's own stone, plaster and cloth: Pillared House, Hill Farmstead, House with an Upper Room, Courtyard House, Street Shops, Gate Market, Olive Press, and Dyers' and Potters' Yard. Their editable Bob sources are in `scripts/judea`. Rebuild them with `npm run dlc:judea-zones`.

## Supplied vessel

| Model | Name | Supplied file |
| --- | --- | --- |
| `galilee-boat` | Galilee Fishing Boat | wooden sailing boat 3d model.glb |

This is a Tripo GLB supplied by the user in `Downloads/tripo-models` and prepared by `scripts/import-tripo-cars.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, and the deck over wide roads | stone fortress wall 3d model.glb |
| Gate over a one-cell road, and the towers (the arch's end, mirrored) | medieval fortress arch 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
