# CityZen DLC Build Toolbar Icons — Handoff for GPT

## Goal
Replace the monochrome line-art `.svg` build toolbar icons across CityZen's DLC packs with **colorful, attractive stylized 3D miniature game UI icons** (160×160 `.webp`, rendered full-bleed inside 42×42px circular toolbar buttons).

## Critical User Workflow Rule
> **Generate and present STRICTLY ONE icon at a time** — do NOT batch multiple icons in a single turn. Show the user each generated icon for approval before moving to the next one.

---

## What Is Already Done

### 1. Raster Icon Support (Fully Implemented)
The build toolbar, utility layer editor, DLC manager, and culture validator have already been updated to support `.webp` / `.png` / `.jpg` icon paths in `pack.json` alongside existing `.svg` icons:

- `shared/src/types/culture.ts` — `validateCultureConfig` now accepts `.svg`, `.png`, `.webp`, `.jpg`, `.jpeg` icon files in `buildingOverrides`, `toolbar.categories`, and `toolbar.services`.
- `client/src/cart/dlcManager.ts` — resolves raster icon paths via `resolveDLCUrl(dlc.base, trimmed)` while continuing to inline `.svg` icons.
- `client/src/ui/cultureToolbar.ts` — added `isRasterIconUrl()` and `applyToolbarIcon(btn, icon)` which renders `<img class="tool-btn-img">` inside `.tool-round-btn-artifact`.
- `client/src/ui/Toolbar.ts` & `client/src/ui/UtilityLayerEditor.ts` — updated category buttons, service subcategory buttons, and building buttons to use `applyToolbarIcon()` (and skip monochrome tinting for raster icons).
- `client/src/ui/styles/main.css` — added `.tool-btn-img` (`border-radius: 50%; object-fit: cover; width: 100%; height: 100%`).

### 2. Approved Art Style & First Completed Icon (Edo Japan 1/10)
- **Approved reference icon:** `dlc/edo-japan/icons/castle.webp` (160×160 WebP, 5.1 KB)
- **Full-resolution reference image:** `/Users/roibenhaim/.gemini/antigravity/brain/2de8c3ce-8230-45b5-be64-86c68c7dfcfd/edo_castle_sample_v3_1798466533745.jpg`
- `dlc/edo-japan/pack.json` has already been updated to point `icons/castle.svg` → `icons/castle.webp`.

---

## Locked-In Art Direction & Prompt Template

Use this exact visual style for every icon so each DLC feels cohesive and pops on CityZen's dark translucent HUD (`42×42px` circular buttons):

- **Style:** High-craft stylized 3D miniature isometric / 3-quarter game UI icon — charming, tactile, vibrant saturated colors, warm golden-hour key light, soft rim lighting, clean bold silhouettes that read instantly at `42×42px`.
- **Composition:** `1:1` square aspect ratio. Subject centered with **~15% margin on all sides** so circular cropping in the toolbar never clips spires, roofs, or bases.
- **Background:** Smooth, rich era-matched gradient (for **Edo Japan**: glowing twilight-blue top-left to warm amber-gold bottom-right, matching `castle.webp`).
- **Hard constraints:** Strictly **NO text, NO labels, NO UI borders/frames/circles drawn into the image, NO watermarks**.

### Post-Processing & Wiring Per Approved Icon
Once the user approves an icon:
1. Convert & resize to 160×160 WebP (~5–8 KB):
   ```bash
   cwebp -resize 160 160 -q 90 <source-image> -o dlc/<dlc-id>/icons/<name>.webp
   ```
2. Replace `"icons/<name>.svg"` with `"icons/<name>.webp"` in `dlc/<dlc-id>/pack.json`.
3. When a DLC's icons are finished:
   - Check its test file in `client/tests/*Dlc.test.ts` (some tests assert `icons/*.svg` filenames and should be updated to accept `.webp` or check the new `.webp` paths).
   - Remove the superseded `.svg` files if no longer referenced, or keep tests aligned.
   - Repack the DLC cart if needed via `scripts/pack-dlc.mjs`.

---

## Next Up: Resume Here!

### Current DLC: `edo-japan` — Edo Japan (1603) (`1/10` done)
1. ~~`castle`~~ — **DONE** (`dlc/edo-japan/icons/castle.webp`)
2. **`fire-tower`** ← **START HERE NEXT** (*Hinomi-yagura Watchtower*: tall tapered dark-cedar timber lattice fire lookout tower on a stone base, curved teal-slate tiled roof pavilion with a gleaming bronze alarm bell, wooden ladder, warm glowing red-orange paper lantern under the eaves, tiny green grass and pink sakura petals at base)
3. `lantern` — *Tōrō Stone Lantern* (used for Machiya Street, Ōdōri Boulevard, Shōtengai Quarter, Roads category)
4. `machiya` — *Machiya Cedar Townhouse* (used for Kaido Trail, Residential, Shokunin Workshops, Zones category)
5. `pagoda` — *Multi-tiered Wooden Pagoda*
6. `sakura` — *Sakura & Bamboo Garden* (cherry blossom tree, vermilion drum bridge over koi pond)
7. `sampan` — *Wooden River Sampan* (traditional Japanese wooden boat with woven canopy & oar, Waterfront category)
8. `scroll` — *Calligraphy Scroll / Terakoya School*
9. `torii` — *Vermilion Torii Shrine Gate*
10. `well` — *Tamagawa Stone Water Well / Jōsui Cistern*

---

## Remaining DLCs (After Edo Japan)

### DLCs with 10 icons each in `dlc/<id>/icons/`
- **`abyssal-reef`** (*Abyssal Reef Colony*): `abyssal-spire`, `biodome`, `hydro-core`, `hyper-tube`, `kelp-coral`, `medbay-cross`, `mini-sub`, `sub-harbor`, `thermal-valve`, `warden-trident`
- **`art-deco-1920s`** (*1920s Art Deco Metropolis*): `ballpark`, `brass-badge`, `city-hall`, `deco-fountain`, `deco-spire`, `fire-engine`, `jazz-marquee`, `ocean-liner`, `vintage-roadster`, `waterworks`
- **`cyberpunk-2099`** (*Cyberpunk 2099*): `cyber-arcade`, `drone-rotor`, `enforcer-shield`, `holo-spire`, `hover-arena`, `hydrofoil`, `megacorp`, `neon-spinner`, `recycler-drop`, `zen-gate`
- **`medieval-europe`** (*Medieval Europe*): `abbey-cross`, `castle-keep`, `fire-bell`, `gothic-cathedral`, `guild-market`, `heraldic-shield`, `horse-cart`, `jousting-banner`, `stone-well`, `wooden-cog`
- **`polynesian-island`** (*Polynesian Island*): `bamboo-cart`, `drum-pavilion`, `moai-tiki`, `palm-tree`, `shell-cistern`, `thatched-hale`, `tiki-torch`, `volcano-marae`, `voyaging-canoe`, `woven-shield`
- **`viking-norse`** (*Viking Norse Coast*): `crossed-axes`, `dragon-longship`, `longhouse`, `mead-hall`, `runestone`, `stave-church`, `timber-cart`, `viking-shield`, `watchtower`, `water-well`
- **`wild-west`** (*Wild West Frontier*): `bank-vault`, `church-steeple`, `covered-wagon`, `mine-pickaxe`, `riverboat`, `saloon-doors`, `sheriff-star`, `steam-train`, `water-tower`, `windmill`

### Other DLCs (Special Cases)
- **`roman-times`** (*Imperial Rome*): currently references 42 built-in SVG keys from `client/src/ui/EraIcons.ts` (no `dlc/roman-times/icons/` folder yet).
- **`age-of-pyramids`** (*Age of Pyramids*): currently has no custom toolbar icons in `pack.json`.
- **`ww2-times`** (*WW2 Times*): currently has no custom toolbar icons in `pack.json`.
