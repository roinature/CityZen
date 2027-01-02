import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import rootPackage from '../package.json';

const DEV_DLC_MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function listFilesRecursive(rootDir: string, curDir = rootDir, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) listFilesRecursive(rootDir, full, out);
    else if (!entry.name.endsWith('.cart.png') && entry.name !== 'README.md') {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

/** Exposes workspace `dlc/<folder>/` packs at `/__dev_dlc/` during `vite` dev for instant testing. */
function devDlcPlugin(): Plugin {
  const dlcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dlc');
  return {
    name: 'cityzen-dev-dlc',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url ?? '').split('?')[0];
        if (!urlPath.startsWith('/__dev_dlc/')) return next();

        if (urlPath === '/__dev_dlc/manifest.json') {
          const dlcs: Array<{ id: string; title: string; base: string; files: string[] }> = [];
          if (fs.existsSync(dlcRoot)) {
            for (const entry of fs.readdirSync(dlcRoot, { withFileTypes: true })) {
              if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
              const dir = path.join(dlcRoot, entry.name);
              const packFile = path.join(dir, 'pack.json');
              if (!fs.existsSync(packFile)) continue;
              let title = entry.name;
              try {
                const parsed = JSON.parse(fs.readFileSync(packFile, 'utf8'));
                title = parsed.cultures?.[0]?.name || title;
              } catch { /* ignore malformed pack */ }
              dlcs.push({
                id: `dev-${entry.name}`,
                title,
                base: `/__dev_dlc/${entry.name}/`,
                files: listFilesRecursive(dir),
              });
            }
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(dlcs));
          return;
        }

        const rel = decodeURIComponent(urlPath.slice('/__dev_dlc/'.length));
        const target = path.resolve(dlcRoot, rel);
        if (!target.startsWith(dlcRoot + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.setHeader('Content-Type', DEV_DLC_MIME[ext] ?? 'application/octet-stream');
        fs.createReadStream(target).pipe(res);
      });
    },
  };
}

function getCommitId(): string {
  const deploymentCommit = process.env.GITHUB_SHA;
  if (deploymentCommit) return deploymentCommit.slice(0, 7);

  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

const commitId = getCommitId();
/** Set for the Wails desktop app: peer-to-peer only, and no service worker. */
const isDesktop = process.env.VITE_DESKTOP === '1' || process.env.VITE_DESKTOP === 'true';
/** Set for the pngcart build (`npm run cart:build`): relative paths, and no service worker. */
const isCart = process.env.VITE_CART === '1';

export default defineConfig(({ mode }) => {
  const rawBase = process.env.VITE_BASE || (isCart ? './' : '/');
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(`v${rootPackage.version} · ${commitId}${mode === 'development' ? ' · dev' : ''}`),
      __DESKTOP_BUILD__: JSON.stringify(isDesktop),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.endsWith('/explore/plans/juniper-court.json')) return 'juniper-court-plan';
            // Plan data is bulky; its own file keeps the main bundle within the offline cache's limit.
            if (/\/world\/floorplans\/(?!FloorPlan\.)/.test(id)) return 'floor-plans';
            // So do three.js and the elevation table, which also rarely change: an update need not fetch them again.
            if (/\/node_modules\/three\/build\//.test(id)) return 'three';
            if (id.endsWith('/shared/src/terrain/elevations.ts')) return 'elevations';
            // The AI mayor's in-browser model runtime: loaded only when a player starts one.
            if (id.includes('/@mlc-ai/web-llm/')) return 'web-llm';
            // The optional real-world map (MapLibre) gets its own RealWorldMap file from being imported on demand. Naming
            // a chunk for it here would pull in helpers the game needs at start, and load the whole map with them.
          },
        },
      },
    },
    server: {
      port: 5173,
    },
    resolve: {
      conditions: ['source', 'import'],
    },
    plugins: [
      devDlcPlugin(),
      !isDesktop && !isCart && VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg'],
        manifest: {
          name: 'CityZen',
          short_name: 'CityZen',
          description: 'A multiplayer city-building game',
          theme_color: '#1a1a2e',
          background_color: '#1a1a2e',
          display: 'fullscreen',
          scope: base,
          start_url: base,
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html}', 'toolbar/modern/*.webp'],
          // The AI mayor's model runtime is large and optional; it is fetched when first used, and
          // needs the network then anyway to download the model.
          globIgnores: ['**/textures/**', '**/pascal/**', '**/assets/web-llm-*.js', '**/assets/llmWorker-*.js', '**/assets/RealWorldMap-*', '**/assets/maplibre-gl-*'],
          // The main bundle is past Workbox's 2 MiB default; keep it precached so the game works offline.
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // The building editor is its own page; the game's fallback must not answer for it.
          navigateFallbackDenylist: [/\/pascal\//],
          runtimeCaching: [],
        },
      }),
    ],
  };
});
