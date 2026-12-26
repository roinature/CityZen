import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import rootPackage from '../package.json';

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
            // The AI mayor's in-browser model runtime: loaded only when a player starts one.
            if (id.includes('/@mlc-ai/web-llm/')) return 'web-llm';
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
          globPatterns: ['**/*.{js,css,html}'],
          // The AI mayor's model runtime is large and optional; it is fetched when first used, and
          // needs the network then anyway to download the model.
          globIgnores: ['**/textures/**', '**/pascal/**', '**/assets/web-llm-*.js', '**/assets/llmWorker-*.js'],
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
