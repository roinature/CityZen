# Town carts

A town cart is a PNG picture of a town that also carries the town. CityZen can import it, and
[Cart Launcher](https://roinature.github.io/carts-registry/) opens it as a page with the map.

## What is in it

The file is an ordinary cart (format 1): a zip in the PNG's private `caRt` chunk. The format's reference is
`internal/cart/cart.go` in the pngcart repo; `client/src/cart/cartFile.ts` is CityZen's own reader and writer.

| File | |
|---|---|
| `index.html` | The map viewer, on its own and with no network access (`viewerPage.ts`) |
| `map.json` | The map as open data (`MapFile` in `townMap.ts`): for each town its site, tile, a letter per cell with a legend, and elevations in metres |
| `towns.json.gz` | The full towns and their residents, for importing (`TownsFile` in `townCart.ts`) |

The player's ID is left out, and residents carry no IDs. Anyone with the file can read the rest.

The picture is the player's own view of the town on screen, in perspective and without the guides
(`SceneManager.photograph`). Only that town is drawn in full, so a cart without it gets a drawn map instead
(`cover.ts`).

Around it goes a cartridge shell, unless the player picks **None**: `frame.ts` redraws the classic, pocket and slim
shells of pngcart's `internal/cart/frame.go`. The manifest's `frame` says where the picture sits, so that Cart
Launcher can change or remove the shell. A change to those shells in pngcart has to be made here too.

## Importing

- Everything is checked on the way in (`readTownCart`), since a cart can come from anyone. A new field on
  `PlacedBuilding`, `ResourceState` or `CityState` has to be added to those checks, or importing drops it.
- A town goes on the land it was built on. On free land it gets a new ID. On your own town's land it replaces
  that town, which has to be ticked in the dialog. On a friend's land it is left out.
- An imported town counts as founded now, so it can't win land from a friend who was away.
- Building work is moved to the new world's clock. Contracts are kept between towns imported together and
  dropped otherwise.

A cart adds towns to a world. **Export Backup** is still the way to save and restore a whole world.

## Checking

`client/tests/townCart.test.ts` covers the format and the import rules. `scripts/check-town-cart.mjs` exports and
imports through the menus in two browsers; it needs the dev server.
