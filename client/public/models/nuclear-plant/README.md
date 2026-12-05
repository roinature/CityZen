# Nuclear plant

Original CityZen asset modeled with Forma 0.4.4 from the user's power-station photograph. Twin hyperbolic cooling towers have open crowns, hollow interiors, basin skirts, V-shaped concrete intake supports and formwork seams. The compound includes paired domed containment buildings, a blue turbine hall, transformers, a switchyard, cooling mains, auxiliary buildings and an administration entrance.

This is a city-scale architectural interpretation. The editable `.forma` source uses metres and Z-up; the GLB uses metres and Y-up. The compound is 48 × 48 m and the cooling towers are 30 m high. Runtime uses `HUMAN_HEIGHT / 1.75` world units per metre, uniformly scaling the grounded model to 3.895 × 3.895 cells inside the existing 4 × 4 lot. Entrance doors are 2.1 m tall.

The three purchased upgrades add a fuel-handling rooftop annex (`tier1_*`), an auxiliary cooling skid (`tier2_*`), and a generator hall (`tier3_*`). Runtime batches geometry by material and upgrade tier: 10 base draw calls and 16 with all upgrades, with 20,424 triangles in the complete export. Each placed plant owns cloned geometry and materials for safe removal and rebuilding. The model loads lazily; the existing procedural plant remains visible if loading fails. Existing plants switch automatically after loading. The Nuclear Plant gallery entry displays the full Forma assembly.

Regenerate with `npm run models:nuclear-plant`. This writes the editable source, GLB, four-view preview and strict geometry/export validation. All exported parts must be watertight, consistently wound and free of non-manifold edges; the tower shells must have an open central bore.

With the client dev server running, run `node scripts/check-nuclear-plant.mjs` for browser integration checks covering load failure, retry, all upgrade levels, lot bounds, resource disposal, city rebuilds and gallery registration. The check uses an isolated browser context and renders the actual service model with an adult-height marker into `in-game.png`. `PLAYWRIGHT_MODULE`, `CHROME_PATH` and `QA_URL` can override local defaults.
