# CityZen DLC: Imperial Rome (Pax Romana)

A Year & Culture DLC cart for CityZen set in **117 AD**.

## What's Included
- **Historical Calendar & Currency**: Starts in `117 AD` (*Pax Romana*), using `Æ` (Aes / Sestertii).
- **Pre-Electric Simulation**: `requiresPower: false` — residential zones, civic buildings, water wheels, aqueduct cisterns, and sewers operate without an electrical grid.
- **Roman Water Infrastructure**:
  - **Roman Aqueduct** (`utility_water_pipe`): renders above ground as arched travertine stone aqueducts with flowing water channels. Its model is `models/aqueduct/aqueduct.glb`, named by `aqueductModel` in `pack.json`; without it the game draws a plain one.
  - **Water Wheel / Noria** (`water_pump_station`): renders as a stone millhouse with an animated spinning timber paddle wheel that lifts water from river/aquifer sources without electricity.
  - **Castellum Aquae** (`water_tower`): renders as an arched stone distribution cistern with a terracotta pavilion roof.
  - **Piscina Limaria** (`water_treatment`): renders as terraced travertine settling basins with a Roman colonnade.
- **Curated Roman Building Roster**: Hides modern highways, railways, airports, power plants, and stunt tracks, and renames remaining infrastructure to Roman equivalents (*Via Strata*, *Cloaca Maxima*, *Curia & Forum*, *Colosseum*, *Vigiles Watch*, etc.).

## Packing the DLC Cart

Run from the repository root:

```bash
npm run dlc:pack
```

This builds `dlc/roman-times/cityzen-culture-imperial-rome.cart.png`, ready to load in Cart Launcher's CityZen Extension slot.

## Editing the Aqueduct

`models/aqueduct/aqueduct.pipe` is the [Bob](https://github.com/bndrwe/bob) source: one pier, and one half arch towards +X that the game turns towards each neighbour. Keep the `pier_*`, `arm_*` and `*_water` names. From that directory:

```bash
bob eval aqueduct.pipe -q --scene --out aqueduct.glb
```

Then re-run `npm run dlc:pack`.

## Adding Custom 3D Roman Models (`.glb`)

1. Place `.glb` files inside `dlc/roman-times/models/` (for example `models/insula.glb`, `models/domus.glb`).
2. Reference them under `cultures[0].buildings` in `dlc/roman-times/pack.json`:
   ```json
   "exclusiveResidentialModels": true,
   "buildings": [
     { "id": "insula", "name": "Roman Insula", "file": "models/insula.glb", "footprint": { "w": 3, "d": 3 } }
   ]
   ```
3. Re-run `npm run dlc:pack`.
