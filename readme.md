# CityZen

A real-time multiplayer 3D city builder game. Players collaborate to build and manage a shared city on a grid, placing buildings, laying roads, and watching their city come to life with animated traffic.

Players found cities on one shared Earth, choosing from ~50 sites across every inhabited continent on an interactive 3D globe that opens on the player's location (time-zone estimate, or precise geolocation on request) and suggests the nearest open sites. Sites live in `shared/src/terrain/sites.ts`; refresh their terrain and the globe texture with `python3 scripts/sample-earth-sites.py --globe`. Each site covers 3.2 km × 3.2 km, sampled at 50 m per cell. The playable map uses elevation shading, with open sea and slopes above a 40% grade closed to construction. Terrain is bundled with the game. [Mapzen elevation data and attribution](https://registry.opendata.aws/terrain-tiles/)

## Play Now

**[roinature.github.io/CityZen](https://roinature.github.io/CityZen/)** — or scan to play on your phone:

<a href="https://roinature.github.io/CityZen/"><img src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=10&data=https%3A%2F%2Froinature.github.io%2FCityZen%2F" alt="QR code linking to CityZen" width="200" height="200"></a>

## Tech Stack

- **Client**: Three.js (3D rendering), Vite + PWA (`vite-plugin-pwa`), WebRTC (`trystero`), IndexedDB
- **Shared**: Pure TypeScript types, constants, terrain, and simulation runtime (`CityRoom`, `PopulationManager`, `WorldTickEngine`)
- **Hosting**: 100% static (GitHub Pages), peer-to-peer; no backend or database
- **Monorepo**: npm workspaces (`shared/`, `client/`)

## Getting Started

### Prerequisites

- Node.js 22+
- npm 9+

### Install & Run

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. The game runs peer-to-peer with no database or backend — share the `?world=<id>` link (or use **Invite Friends**) to play across devices or tabs.

> For 4G/5G mobile cellular networks behind strict CGNAT, configure optional TURN relay credentials (see [client/.env.example](client/.env.example)).

### Build for Production

```bash
npm run build
```

To build just the static client for GitHub Pages:

```bash
npm run clean && npm run build -w shared && VITE_BASE=/CityZen/ npm run build -w client
```

## Desktop App (Wails v3)

The desktop app is the peer-to-peer web client in the system webview (`WKWebView`, `WebView2`, `WebKitGTK`), wrapped by a small Go program. It plays in the same worlds as the web build. macOS is the only platform it has been run on.

**Prerequisites** (besides Node): Go 1.26+, the Wails CLI (`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`, with `$HOME/go/bin` on your `PATH`), and on macOS the Xcode Command Line Tools.

```bash
npm run desktop:dev     # run with Vite hot reload
npm run desktop:build   # package; on macOS this writes bin/CityZen.app
go test .               # Go tests (client/dist must exist, so build first)
```

- **Build flag**: `VITE_DESKTOP=1` leaves out the service worker. The build tasks set it, and always rebuild `client/dist`.
- **Invites**: desktop invite links point at the public web build; override it with `VITE_PUBLIC_WEB_URL`. To join a world, paste a link or World ID under **Invite Friends → Join a Friend's World**.
- **Links**: a packaged app also opens `cityzen://?world=<id>&cityId=<id>`.
- **Saves** are separate from the browser's. Use **Export / Import Backup** to move a world between them.
- **Signing**: the macOS bundle is ad-hoc signed, which is fine on the machine that built it. To distribute it, sign and notarize with a Developer ID (`wails3 task darwin:sign:notarize`).
- **macOS version**: the bundle declares macOS 13 or later. `wails3 task common:update:build-assets` regenerates the `Info.plist` files with an older minimum, so restore `LSMinimumSystemVersion` afterwards.

## Town Carts

Menu → **Export Cart…** saves one or more of your towns as a picture (`.cart.png`) with the whole town inside: buildings, residents, budget and terrain map. **Import Cart…**, in the menu or on the globe, adds the towns to your map as your own. They go on the same land, and never displace a friend's town. The picture is also a [pngcart](https://roinature.github.io/carts-registry/) cart, so Cart Launcher opens it as a map to look around. Send it as a file, because apps that re-encode pictures remove the town. See [docs/town-carts.md](docs/town-carts.md).

## Roads, rails and street-following lots

Roads and rails support optional **Tile / Freeform** drawing. Freeform routes can
be reshaped with connected branches, live crossings, adapting polygon lots and
continuous car/train rerouting. See the [feature guide and development handoff](docs/freeform-transport.md)
for controls, architecture, limitations and regression commands.

## Project Structure

```
CityZen/
├── main.go                         # Desktop app: window, menu, cityzen:// links
├── desktop_service.go              # Desktop app: dialogs and browser, callable from the page
├── quit_gate.go                    # Desktop app: save before quitting
├── Taskfile.yml, build/            # Wails build and packaging config
├── shared/                         # Types, constants, terrain, and simulation runtime
│   └── src/
│       ├── types/                  # Grid, Building, Resources, City, World, Events
│       ├── constants/              # Building definitions, economy, simulation, grid
│       ├── logic/                  # Placement validation, simulation, migration, town planner
│       ├── terrain/                # Bundled Earth elevation sites
│       └── sim/                    # CityRoom, PopulationManager, WorldTickEngine
└── client/                         # Three.js browser + PWA client
    ├── src/
    │   ├── main.ts                 # Entry point, wires everything together
    │   ├── scene/                  # SceneManager, CameraController, Lighting, Grid
    │   ├── world/                  # Terrain, BuildingFactory, CityRenderer, CarManager, DriveMode
    │   ├── input/                  # BuildMode (placement, demolish, drag-draw)
    │   ├── desktop/                # Page side of the desktop app (nativeBridge.ts)
    │   ├── cart/                   # Towns packed into pictures (.cart.png)
    │   ├── ui/                     # Toolbar, ResourceBar, Lobby, WorldMap, GameMenu, OptionsPanel
    │   └── network/
    │       ├── CityConnection.ts   # Shared transport interface
    │       └── p2p/                # Distributed WebRTC mesh
    │           ├── P2PGameClient.ts
    │           ├── LocalCityHost.ts
    │           ├── LocalStore.ts   # IndexedDB saves + JSON backup/restore
    │           ├── rtcConfig.ts    # STUN + optional TURN configuration
    │           ├── invite.ts       # Invite link building and parsing
    │           └── siteConflict.ts # Deterministic offline site-claim tie-breaker
    └── tests/                      # P2P unit tests (node --test)
```

## Gameplay

### Buildings

Prices are real 2025 US dollars. A few examples:

| Building          | Cost   | Upkeep a year | Size |
|-------------------|--------|---------------|------|
| Street            | $25k   | $288          | 1x1  |
| Wind Turbine      | $5.3M  | $118k         | 1x1  |
| Police Station    | $5.7M  | $88k          | 2x2  |
| Fire Station      | $9.7M  | $198k         | 2x2  |
| Clinic            | $11M   | $170k         | 2x2  |
| Elementary School | $30M   | $312k         | 2x2  |
| Solar Farm        | $35M   | $480k         | 2x2  |
| Hospital          | $210M  | $2.2M         | 3x3  |
| Nuclear Plant     | $2.6B  | $46M          | 4x4  |

Upkeep covers the building and its vehicles. Wages are charged for each resident a department serves.

### Controls

- **Left click**: Place selected building
- **Left click + drag**: Draw a road or paint a zone rectangle, then release to build. Zones come with streets wherever lots would be more than two cells from a road; the preview shows them and the cost includes them
- **Right click**: Demolish building under cursor
- **WASD / Arrow keys**: Pan camera
- **Scroll wheel**: Zoom in/out
- **Right-drag / middle-drag** (or **Shift + left-drag**): Orbit: sideways to rotate, up and down to tilt
- **Q / E**: Rotate camera · **R / F**: Tilt
- **Space**: Pause / resume · **1-3**: Game speed
- **B**: Toggle bulldozer
- **ESC**: Open/close game menu (or deselect building). **Restart City** there clears the town on screen; **Reset Map** deletes all your towns in this world, after offering a backup

On a touchscreen:

- **Tap** a plot with a tool selected to build or bulldoze.
- **Drag** to move the map. With a road or zone selected, a one-finger drag draws a road or fills a rectangle.
- **Use two fingers** to move or pinch-zoom the map, and twist to rotate it, with any tool selected. The camera buttons also zoom and rotate.

### Town Planner

Menu → **Town Planner**, or its button on the right toolbar, replaces the city with a planned town, with a live preview. Streets reach every buildable pocket of the town, and blocks are zoned all the way through so neighbourhoods can grow. Pick a character (city, crossroads, hill, river or village) and a seed, then adjust blocks, curves, cul-de-sacs, downtown, parks, parking and roads out. The same settings on the same site always give the same town.

### Auto Maintain

The wrench on the right toolbar surveys the city and plans what it is missing: power plants, lines and upgrades, water and sewage works and pipes to every zoned lot, police and fire stations in reach of every zone, even with no residents, and clinics where residents lack them. Schools, arts and parks are optional. So is **Upgrade grown zones**, which moves fully grown lots up to the next density (low to medium, medium to high), from the centre outwards. It needs demand for more homes or jobs, a reasonably happy city, and power, water and sewage with room to spare; utilities ticked in the same run are expanded to match. It costs the same as rezoning by hand, but the people and businesses stay. The panel previews the work on a map with its cost and effect on income. It plans for the city's size and growth: existing plants are upgraded, and a big plant is built rather than ever more small ones once the city can use it. Power is clean: at real prices, wind and solar cost less for each MW than coal. With **Replace outdated plants** on, wind and solar take over from coal, nuclear plants from wind and solar in cities big enough to use one, pump stations and treatment plants from water towers, and sewage plants from sewage stations, wherever the land, upkeep and refunds that frees are worth the price. Old plants keep running until the new ones are ready. When money is short, water and sewage keep their share, and police, fire and clinics split what is left. Power plants and sewage works go in or beside industrial zones where they can, leaving at least half the industrial lots for factories. Water can also come from your adjoining towns: when one produces more than it needs, the plan may sign a deal with it, lay the pipes to the shared edge, and pay for what is delivered each tick. The seller keeps a reserve and never goes short for it. Pick the categories and a spending limit, then build. Developed lots are never cleared, though services may use empty ones. Land an old plant leaves behind is zoned like the lots beside it, at the usual price per lot; the same goes for the old site of a building you move. Land you bulldoze stays clear.

### Looks

**V** or the **View** button switches between skyline, isometric, top-down and street cameras. Options has city styles, skyline height, crosswalks and trees. Low-density homes grow as hipped-roof cottages, gabled porch houses, or flat-roof homes; medium-density apartments use balcony, corniced, or roof-terrace families. Entrances and balconies face an adjacent street, with repeatable designs for each lot. Building shading and the planner's vocabulary are adapted from [citygen](https://github.com/hxtnv/citygen); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

### Resources

Resources update every simulation tick, one second apart:
- **Money**: Real 2025 US dollars. Earned from taxes, utility bills, and state and federal aid; spent on construction, upkeep and public services. Each game day settles one year of the city's budget, so a 30-year bond is repaid over 30 days. The figures and their sources are in `shared/src/constants/realWorld.ts`; estimates are listed in `money.ts` and `buildCosts.ts`. Cities saved before this are converted when they load
- **Population**: Grows based on available housing capacity and citizen needs
- **Happiness**: Affected by parks (+), services, taxes, and factories (-)

## Multiplayer (Distributed Peer-to-Peer)

CityZen runs **without a central database**. Each player's browser or phone owns and simulates their own city locally and connects to friends over WebRTC (`trystero`):

### Flow

1. Open the game — you are placed in a shareable Earth world (`?world=<id>`)
2. Claim an Earth site to found your city (saved locally in IndexedDB)
3. Tap **Invite Friends** to share your `?world=<id>` link
4. Friends appear live on the Earth map with status badges (**Yours · Local**, **Online**, or **Offline · Cached**)
5. Visit a friend's city to **co-build together in real time**, or connect edge roads to exchange citizens between cities
6. If a city's owner closes the app or locks their phone, visitors seamlessly switch to a **Read-Only cached view** and resume live editing when the owner reconnects

## Game Menu

Press **ESC** or click the **Menu** button to access:

- **Save Game**: Flush your city state to local IndexedDB immediately
- **Load Game**: Switch between your cities and friends' cities in this world
- **Town Planner**: Generate a procedural town layout with live preview
- **Auto Maintain**: Plan and build missing utilities and services within a budget
- **Export / Import Backup**: Save or restore your world as a `.json` file across devices
- **Restart City**: Reset your city to a blank state
- **End Game**: Save and return to the Earth map
- **Options**: Configure game settings

### Options

- Show/hide grid overlay
- Enable/disable car traffic and adjust max car count
- City styles, skyline height, crosswalks, and trees
- Camera pan speed and view presets
- Toggle shadows and post-processing
- Auto resolution: draws the scene at fewer pixels while frames are slow, and sharpens it again when there is room

Options are persisted in `localStorage`.

## Persistence

- Owned cities, local population, and cached snapshots of friends' cities are stored in **IndexedDB** (`LocalStore`), auto-saving on changes and immediately on mobile background/screen-lock (`visibilitychange` / `pagehide`); the desktop app also saves before it quits
- Manual **Export / Import Backup (.json)** is available in the Game Menu
- Installing the PWA (**Add to Home Screen** on mobile) helps protect local saves from browser storage eviction

## Architecture

### Owner-Authoritative P2P Mesh

Each player's device runs `LocalCityHost` (wrapping `CityRoom`, `PopulationManager`, and `WorldTickEngine` from `@cityzen/shared`) exclusively for the city(ies) they own. Peers exchange lightweight world announcements (~200 B), targeted incremental city events (`BUILDING_PLACED`, `RESOURCES_UPDATE`, `ZONE_GROWTH`), co-build commands, and cross-city citizen migration over WebRTC DataChannels.

### Shared Logic

Pure TypeScript modules in `shared/` handle placement validation, economy, Maslow satisfaction, migration, town planning, and the tick runtime — run by each player's browser P2P host.

### Car System

The client-side `CarManager` spawns animated cars on road tiles. Cars navigate by preferring to continue straight, turning at intersections, and reversing at dead ends. Car count scales with the number of connected road tiles.

An **unconnected road** has no drive to the map edge (or, in a town whose roads never reach the edge, to its largest road network). It has no cars, its depots cannot send vehicles out, and each of its tiles is tinted red with a no-entry sign until it is joined up.

Press **C** or tap **Drive** to take a car for a drive yourself.
