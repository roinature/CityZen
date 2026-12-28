# Abyssal Reef Colony (2085) — CityZen Culture DLC

An underwater reef metropolis culture pack for CityZen, powered by the opt-in `environment: { mode: "underwater" }` engine hook.

## Highlights
- **True Underwater Atmosphere:** Deep ocean blue-teal sky & exponential fog (reacting to day/night), shimmering overhead ocean surface ceiling with Snell's window and caustics, volumetric underwater light shafts, drifting bioluminescent plankton, and overhead schooling reef fish, manta rays, and reef sharks.
- **Identity:** `abyssal-reef` ("Deep Sea Age", 2085, currency `≋`), 12 oceanic town names, 20 oceanic street-name roots, and a custom **Abyssal Colony** toolbar with 10 SVG icons.
- **25 Low-Poly GLB Models:**
  - **4 Residential:** Bubble Pod Habitat, Coral Biodome, Tiered Aqua Tower, Deep Sea Manor Dome (translucent cyan glass domes over warm-lit titanium interiors).
  - **12 Civic, Landmark, Waterworks & Park:** Ocean Command Dome, Abyssal Spire Beacon, Aqua Theater Dome, Deep Marine Museum, Sub Racing Arena, Maritime Tribunal Dome, Reef Warden Station, Thermal Containment Bay, Hyperbaric Medbay, Oceanography Academy, Desalination Hydro-Core, and Bioluminescent Kelp Garden.
  - **6 Underwater Vehicles (`hasLights: true`):** Mini-Sub Pod, Glass Bathysphere, Aqua Shuttle Sub, Reef Taxi Sub, Warden Patrol Sub, and Salvage Fire Sub.
  - **2 Deep-Sea Vessels:** Research Submersible and Heavy Cargo Sub.
  - **1 Street Furniture:** Bioluminescent Street Beacon.

## Rebuilding & Packing
```bash
node scripts/build-abyssal-models.mjs
npm run dlc:pack -- dlc/abyssal-reef
```
