# CityZen DLC: Imperial Rome (Pax Romana)

A complete Year & Culture DLC cart for CityZen set in **117 AD**.

## What's Included
- **Historical Calendar, Currency & Naming**:
  - Starts in `117 AD` (*Pax Romana*), using `Æ` (Aes / Sestertii).
  - Latin street names (`streetTheme: "roman"` — *Via Appia*, *Cardo Flaminia*, *Decumanus Aurelia*, *Vicus Sacra*) and 16 Roman colony town names (*Roma Nova*, *Ostia*, *Pompeii*, *Aquileia*, etc.).
- **Pre-Electric Simulation**: `requiresPower: false` — zones, civic buildings, water wheels, aqueduct cisterns, and sewers operate at full efficiency without electricity.
- **Roman Water Infrastructure**:
  - **Roman Aqueduct** (`utility_water_pipe`): renders above ground as arched travertine stone aqueducts with flow-colored water channels.
  - **Water Wheel / Noria** (`water_pump_station`): animated spinning timber paddle wheel lifting river/aquifer water without power.
  - **Castellum Aquae** (`water_tower`) & **Piscina Limaria** (`water_treatment`): stone cisterns and terraced settling basins.
- **37 Custom Roman 3D `.glb` Assets**:
  - **Residential (`exclusiveResidentialModels: true`)**: *Insula*, *Domus*, *Villa*.
  - **Civic, Culture, Safety, Health & Harbor (`25 BuildingType overrides`)**: *Colosseum*, *Temple of Jupiter*, *Curia & Forum*, *Senate House*, *Basilica*, *Triumphal Arch*, *Roman Theater*, *Odeon*, *Tabularium*, *Imperial Thermae*, *Medicus Practice*, *Necropolis*, *Bibliotheca*, *Athenaeum*, *Ludus Litterarius*, *Grammaticus School*, *Cohortes Urbanae Barracks*, *Castra Praetoria*, *Carcer*, *Vigiles Watch*, *Prefecture of the Vigiles*, *Portus Romanus*, *Horti & Piazza*, *Portico of Statues*, *Forum of Statues*.
  - **Ambient Road Traffic (`exclusiveVehicles: true`)**: *Roman Biga Chariot*, *Amphora Cart (Plaustrum)*, *Patrician Carriage (Raeda)*.
  - **Service Fleets (`serviceRole`)**: *Vigiles Siphon Wagon*, *Cohortes Urbanae Chariot*, *Valetudinarium Medicus Cart*, *Cloaca Refuse Cart*.
  - **Maritime Traffic (`exclusiveBoats: true`)**: *Roman Trireme Galley* & *Roman Corbita Merchant Ship*.
- **Roman Streets & Citizens**:
  - Clean paved stone *Viae* (no modern painted lane lines, zebra crosswalks, or LED traffic lights).
  - Bronze brazier torch columns & travertine stone benches (hiding modern hydrants, bins, and bus shelters).
  - Roman toga & tunic citizen clothing palette.

## Commands

```bash
npm run dlc:roman-insula   # Build models/insula.glb from its Bob source
npm run dlc:roman-models   # Regenerate the other procedural Roman .glb assets too
npm run dlc:wall-kits -- ~/Downloads/walls   # Cut models/city-wall.glb from the supplied wall and arch
npm run dlc:pack           # Pack dlc/roman-times/cityzen-culture-imperial-rome.cart.png
npm run dev                # Auto-mounts dlc/roman-times in the New City Era / DLC picker
```

## Supplied city walls

| Pieces of `city-wall.glb` | Supplied file |
| --- | --- |
| Wall, and the deck over wide roads | stone fortress wall 3d model.glb |
| Gate over a one-cell road, and the towers (the arch's end, mirrored) | medieval fortress arch 3d model.glb |

These are Tripo GLBs supplied by the user in `Downloads/walls` and prepared by `scripts/build-wall-kits.mjs`, as listed in `scripts/lib/tripoWalls.mjs`. Creator and license information was not included with the supplied files, and no third-party license or public-domain status is asserted here.
