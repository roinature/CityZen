# Wails v3 Native Desktop (Client-Only P2P) — Handover

## 1. Objective & Confirmed Scope

Pack **CityZen** into a **Wails v3** (`github.com/wailsapp/wails/v3`) Go desktop application that:
- Renders in the OS **native webview** (`WKWebView` on macOS, `WebView2` on Windows, `WebKitGTK` on Linux).
- Runs **strictly client-only with peer-to-peer (P2P) networking** (`@cityzen/shared` local simulation + `trystero` WebRTC mesh + local persistence) — no embedded Node/Express/Go game server and no Supabase/Prisma runtime dependency in the desktop app.

### Confirmed Decisions
1. **Preserve existing web & legacy server files**: Keep `server/`, `api/`, `vercel.json`, and the GitHub Pages static web build intact in the repository. Only `shared/` + `client/` (in P2P-only mode) are packed into Wails v3.
2. **Local macOS build verification**: Build and package the native macOS `.app` bundle locally to verify end-to-end compilation and signing.

---

## 2. Current Environment & Repository State

- **Git status**: Clean working tree on `main` (`667e188`) prior to creating this handover file; no source files were modified.
- **Installed local toolchain** (already set up on this machine):
  - **Go**: `1.27.4` at `/opt/homebrew/bin/go`
  - **Wails v3 CLI**: `v3.1.0` at `~/go/bin/wails3` (ensure `$HOME/go/bin` is on `PATH`: `export PATH="$HOME/go/bin:$PATH"`)
  - **Node.js**: `v24.22.2` (`npm` workspaces enabled)
  - **Apple Command Line Tools**: `/Library/Developer/CommandLineTools`

---

## 3. Relevant Codebase Findings

CityZen's browser client **already implements distributed owner-authoritative P2P** as its default transport:

| Path | Role & Desktop Considerations |
|---|---|
| `shared/` (`@cityzen/shared`) | Pure TypeScript types, terrain data, and simulation engine (`CityRoom`, `PopulationManager`, `WorldTickEngine`). Must be built (`npm run build -w shared`) before `client/`. |
| `client/src/network/p2p/P2PGameClient.ts` | WebRTC mesh using `trystero` (`0.27.0`, `@trystero-p2p/nostr` signaling relays + `RTCPeerConnection` / `RTCDataChannel`, `APP_ID = 'cityzen-p2p-v2'`). Works natively in `WKWebView` / `WebView2` / `WebKitGTK` and is wire-compatible with web/mobile players in the same `worldId`. |
| `client/src/network/p2p/LocalCityHost.ts` | Runs local authoritative simulation for cities owned by this device. |
| `client/src/network/p2p/LocalStore.ts` | Persists owned worlds and offline peer city snapshots in IndexedDB (`cityzen_p2p_v2`), plus JSON backup export/import (`cityzen-p2p-backup` v2). |
| `client/src/network/p2p/rtcConfig.ts` | Configures public STUN servers (`stun.l.google.com:19302`, `stun.cloudflare.com:3478`) and optional `VITE_ICE_SERVERS` / `VITE_TURN_*` build env vars. |
| `client/src/main.ts` | `resolveP2PWorld()` (lines 82–105) & `connect()` (lines 108–112) only use legacy `GameClient` (`@supabase/supabase-js`) if `?server` is present. `shareWorldInvite()` (lines 670–676) builds `${window.location.origin}${window.location.pathname}?${params}`. Backup export/import (lines 1296–1322) uses `<a download>` on a `blob:` URL and `<input type="file">`. |
| `client/src/ui/ShareModal.ts` | Renders invite QR code + copyable link. Needs a way for desktop users (who have no browser URL bar) to **join/switch to a friend's World ID or pasted invite link**, and needs a real public web URL instead of `wails://wails.localhost`. |
| `client/vite.config.ts` | Includes `VitePWA` (`vite-plugin-pwa`). Service workers should be disabled for desktop builds (`VITE_DESKTOP=1`) so they do not conflict with Wails' `wails://` custom scheme or embedded asset server. |
| `client/src/ui/WorldMap.ts` | Contains an external attribution `<a target="_blank" href="https://registry.opendata.aws/terrain-tiles/">` (line 93) that should open in the system browser rather than inside the game webview. |

---

## 4. Implementation Plan

### Phase 1: Adapt `client/` for Desktop P2P-Only Mode (`VITE_DESKTOP=1`)

1. **Vite config (`client/vite.config.ts`)**:
   - Read `const isDesktop = process.env.VITE_DESKTOP === '1' || process.env.VITE_DESKTOP === 'true';`.
   - Omit `VitePWA(...)` from `plugins` when `isDesktop` is true.
   - Define `__DESKTOP_BUILD__: JSON.stringify(isDesktop)` (and declare `const __DESKTOP_BUILD__: boolean;` in `client/src/vite-env.d.ts`).

2. **Force P2P-only & tree-shake legacy server client (`client/src/main.ts`)**:
   - In `resolveP2PWorld()`, ignore `?server` when `__DESKTOP_BUILD__` is true so desktop builds always resolve a valid `P2P_WORLD`.
   - Move `GameClient` to a conditional dynamic `import('./network/GameClient.js')` inside `connect()` when `!__DESKTOP_BUILD__ && !P2P_WORLD` (and move `type GameCallbacks` to `CityConnection.ts` or type-only import) so `@supabase/supabase-js` and `/api/*` code are completely excluded from the desktop bundle.

3. **Shareable Invite Links & In-App World Switching (`client/src/ui/ShareModal.ts`, `client/src/main.ts`, `client/src/ui/styles/main.css`)**:
   - **Invite URL base**: In Wails, `window.location.origin` is `wails://wails.localhost` (or `http://wails.localhost`). When `__DESKTOP_BUILD__` is true or `window.location.protocol` is not `http:`/`https:` (or host ends with `wails.localhost`), construct invite links using `import.meta.env.VITE_PUBLIC_WEB_URL || 'https://roinature.github.io/CityZen/'` so QR codes and copied links work across desktop, web, and mobile peers.
   - **Join World UI**: Because native windows have no address bar, add a **"Join a Friend's World"** row inside `ShareModal` (accepting either a raw World ID `^[\w-]{4,64}$` or a full URL containing `?world=<id>` / `cityzen://...`). Submitting saves `LAST_WORLD_KEY`, updates `?world=<id>` (plus optional `cityId`), and reloads cleanly into that world.

4. **Native Desktop Bridge (`client/src/desktop/nativeBridge.ts`)**:
   - Detect Wails v3 runtime (`typeof window !== 'undefined' && '_wails' in window`).
   - **Backups**: In `WKWebView`, `<a download>` on `blob:` URLs does not reliably open a save sheet. When running in Wails, route `onExportBackup` and `onImportBackup` to Go's native `SaveFile` / `OpenFile` dialogs (via Wails `@wailsio/runtime` `Call.ByName("main.DesktopService.SaveBackup", ...)` / `OpenBackup`, or generated bindings from `wails3 generate bindings -b`), keeping the existing DOM fallback for browsers.
   - **External links**: Add a document click listener in desktop mode for `<a href="https://..." target="_blank">` that calls ` preventDefault()` and opens the URL in the OS browser via Wails (`Browser.OpenURL` or `DesktopService.OpenExternalURL`).
   - **Deep links**: Listen for custom Wails event `cityzen:open-url` (`cityzen://?world=<id>&cityId=<id>`) to switch worlds/cities when opened from macOS Launch Services.

---

### Phase 2: Create Wails v3 Go Application & Build Config

1. **Go Module & Entrypoint (repo root)**:
   - `go.mod`:
     ```go
     module github.com/roinature/cityzen

     go 1.26.0

     require github.com/wailsapp/wails/v3 v3.1.0
     ```
   - `main.go`:
     - Embed built client assets with `//go:embed all:client/dist` and `fs.Sub(assets, "client/dist")` passed to `application.AssetFileServerFS(distFS)`.
     - Register `DesktopService` (`desktop_service.go`) exposing:
       - `SaveBackup(defaultFilename string, content string) (bool, error)` using `app.Dialog.SaveFile().SetFilename(defaultFilename).AddFilter("CityZen Backup (*.json)", "*.json").PromptForSingleSelection()`.
       - `OpenBackup() (string, error)` using `app.Dialog.OpenFile().AddFilter("CityZen Backup (*.json)", "*.json").PromptForSingleSelection()`.
       - `OpenExternalURL(rawURL string) error` validating `https://` / `http://` and calling `app.Browser.OpenURL(rawURL)`.
     - Configure `application.New(application.Options{...})`:
       - `Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true}`
       - **Important macOS native menu**: Set `app.Menu.Set(...)` with `AppMenu()`, `EditMenu()`, `ViewMenu()`, and `WindowMenu()`. Without `EditMenu()` on macOS Cocoa, `Cmd+C` / `Cmd+V` / `Cmd+A` will not work inside `WKWebView` text inputs (player name, city name, world invite input).
     - Create main `WebviewWindow`:
       - `Title: "CityZen"`, `Width: 1280`, `Height: 800`, `MinWidth: 900`, `MinHeight: 600`
       - `BackgroundColour: application.NewRGB(26, 26, 46)` (matches `#1a1a2e`, avoiding startup white flash)
       - `URL: "/"`
     - Handle `events.Common.ApplicationLaunchedWithUrl`: read `event.Context().URL()` and emit `"cityzen:open-url"` to the frontend (and store any cold-launch URL so the frontend can also query `DesktopService.ConsumeLaunchURL()` once initialized).

2. **Wails v3 `Taskfile.yml` & `build/` Assets**:
   - Scaffold or copy standard Wails v3.1.0 `Taskfile.yml` and `build/` (`build/config.yml`, `build/Taskfile.yml`, `build/darwin/`, `build/windows/`, `build/linux/`).
   - Point `build/Taskfile.yml` frontend tasks at the monorepo root instead of `frontend/`:
     - `install:frontend:deps`: `npm install` at root.
     - `build:frontend`: `npm run build -w shared && VITE_DESKTOP=1 npm run build -w client` (generates `client/dist/**/*`).
     - `dev:frontend`: `npm run build -w shared && VITE_DESKTOP=1 npm run dev -w client -- --port {{.VITE_PORT}} --strictPort`.
     - `generate:bindings`: `wails3 generate bindings -b -d client/src/desktop/bindings -ts -i` (`-b` uses Wails' bundled runtime so `client/package.json` stays dependency-free for web builds).
   - Register custom URL scheme `cityzen` (`CFBundleURLTypes` -> `CFBundleURLSchemes: ["cityzen"]`) in `build/darwin/Info.plist` and `build/darwin/Info.dev.plist`.
   - Generate `build/appicon.png` (1024×1024 from `client/public/favicon.svg` / `pwa-512x512.png`) and run `wails3 generate icons` to produce `build/darwin/icons.icns` and `build/windows/icon.ico`.
   - Add root `package.json` convenience scripts (e.g., `"desktop:dev": "wails3 dev -config ./build/config.yml"`, `"desktop:build": "wails3 task package"`) and update `.gitignore` (`bin/`, `client/src/desktop/bindings/`, `*.syso`).

---

### Phase 3: Verification Checklist

- [x] `npm run build -w shared && node --experimental-transform-types --test shared/tests/*.test.ts client/tests/*.test.ts`: 91/91 pass. Without the flag, `buildingCard`, `rail` and `serviceVehicles` fail to load on `667e188` too (Node rejects TypeScript parameter properties).
- [x] `npm run build -w client` (web/PWA build keeps `sw.js`).
- [x] `VITE_DESKTOP=1 npm run build -w client` (no `sw.js`, no Supabase code).
- [x] `wails3 task darwin:package` produces an ad-hoc signed `bin/CityZen.app` that passes `codesign --verify --deep --strict`.
- [x] `readme.md` has desktop instructions.

---

## 5. Implementation Notes

Where the build differs from the plan above:

- **No generated bindings.** `nativeBridge.ts` loads `/wails/runtime.js` at run time and uses `Call.ByName`.
- **Save before quit** (`quit_gate.go`). The web build's save-on-exit handlers do not cover a native quit: with the gate disabled, a change made 100 ms before quitting was lost.
- **`identity: 'none'`** for trystero in desktop builds. Its stored signing key made WebKit create a keychain entry, which prompted for the password once the app's ad-hoc signature changed.
- **macOS 13 minimum** instead of 12, because Go 1.27 objects are built for 13.
- The **Join a Friend's World** row also shows in the web build.

Tested on macOS with a temporary instrumented copy of the app: claim a city, invite link, relaunch persistence, quit and window-close saves, cold and warm `cityzen://` links, dev mode, and live visits from a second desktop app and from the web build in headless Chrome. The first desktop-to-desktop visit took 58 s to find the host, later ones about 1 s.

Not tested: the native save/open dialogs, Cmd+C/V in text fields, external links opening in the browser, and Windows or Linux (Windows only cross-compiles).
