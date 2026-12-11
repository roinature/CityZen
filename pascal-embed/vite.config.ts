import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const shim = (file: string) => fileURLToPath(new URL(`./src/next-shims/${file}`, import.meta.url));

/** Pascal's app serves its icons from the site root; here they sit beside the page, under pascal/icons. */
function relativeIcons(): Plugin {
  return {
    name: 'cityzen-pascal-relative-icons',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/](@pascal-app|pascal-app)[\\/]/.test(id) || !code.includes('/icons/')) return;
      return { code: code.replace(/(['"`])\/icons\//g, '$1./icons/'), map: null };
    },
  };
}

// Pascal's editor as static files under CityZen's public folder: served from the game's
// own origin, so it shares IndexedDB with CityZen and needs no Pascal server.
export default defineConfig({
  base: './',
  plugins: [relativeIcons(), react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@\//, replacement: fileURLToPath(new URL('./src/pascal-app/', import.meta.url)) },
      // The editor only uses Next for <Image>; a plain <img> does the same job here.
      { find: /^next\/image$/, replacement: shim('image.tsx') },
      { find: /^next\/dist\/shared\/lib\/image-config-context\.shared-runtime$/, replacement: shim('image-config-context.ts') },
      { find: /^next\/dist\/shared\/lib\/image-config$/, replacement: shim('image-config.ts') },
      { find: /^next\/dist\/shared\/lib\/match-remote-pattern$/, replacement: shim('match-remote-pattern.ts') },
    ],
    dedupe: ['react', 'react-dom', 'three', '@react-three/fiber', 'zustand'],
  },
  define: {
    'process.env.__NEXT_IMAGE_OPTS': 'undefined',
  },
  server: { port: 5180 },
  build: {
    outDir: '../client/public/pascal',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 20000,
  },
});
