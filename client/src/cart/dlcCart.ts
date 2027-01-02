import * as THREE from 'three';
import { strToU8 } from 'fflate';
import type { CultureConfig } from '@cityzen/shared';
import { buildPascalExterior, disposePascalExterior } from '../world/PascalExterior.js';
import type { PascalBuilding } from '../world/explore/PascalInterior.js';
import { CITYZEN_DLC_REGISTRY_URL, encodeCart, type CartManifest } from './cartFile.js';
import { toPng } from './cover.js';
import { drawFrame, type CartFrame, type FrameStyle } from './frame.js';

const COVER_SIZE = 768;

function slugOf(text: string): string {
  const s = text.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return s || 'building';
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dlcInfoPage(title: string): string {
  const safe = escapeHtml(title);
  return `<!doctype html><meta charset="utf-8"><title>${safe}</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#15130f;color:#eee6d6;font:16px/1.5 system-ui,sans-serif;text-align:center}
main{max-width:30em;padding:2em}h1{font-size:1.6em;margin:.3em 0}.k{font-size:2.6em}code{background:#25211a;padding:.15em .45em;border-radius:6px;color:#f3d28c}p{color:#b9ae99}</style>
<main><div class="k">🧩</div><h1>${safe}</h1>
<p>This is a DLC cart for <code>cityzen</code>. Add it to Cart Launcher and plug it into CityZen's Extension slot to use this building in your city.</p></main>`;
}

/** Converts a PascalBuilding into a self-contained Three.js Group scaled to real proportions. */
function buildExportGroup(building: PascalBuilding): { group: THREE.Group; dispose: () => void } {
  const variants = buildPascalExterior(building);
  const model = variants[1]; // street-facing orientation
  const group = new THREE.Group();
  group.name = 'cityzen-dlc-building';
  for (const { geometry, material } of model.parts) {
    const geom = geometry.clone();
    geom.scale(model.size.x, model.size.y, model.size.z);
    const mesh = new THREE.Mesh(geom, material.clone());
    group.add(mesh);
  }
  disposePascalExterior(variants);
  return {
    group,
    dispose: () => {
      group.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
          else child.material.dispose();
        }
      });
    },
  };
}

/** Exports a Three.js Object3D to binary GLB bytes. */
async function exportGLB(object: THREE.Object3D): Promise<Uint8Array> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(object, { binary: true });
  if (!(result instanceof ArrayBuffer)) {
    throw new Error('GLB export did not produce binary data');
  }
  return new Uint8Array(result);
}

/** Renders a 3/4 studio snapshot of the building for the DLC cartridge cover. */
function renderBuildingCover(object: THREE.Object3D, title: string): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = out.height = COVER_SIZE;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas for DLC cover');

  // Warm dusk-to-sky studio backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, COVER_SIZE);
  bg.addColorStop(0, '#1e3246');
  bg.addColorStop(0.65, '#3b5869');
  bg.addColorStop(1, '#26332c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, COVER_SIZE, COVER_SIZE);

  try {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(COVER_SIZE, COVER_SIZE, false);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x4c5a52, 2.2));
    const sun = new THREE.DirectionalLight(0xfff0d9, 3.2);
    sun.position.set(6, 10, 7);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x88c4ff, 1.4);
    rim.position.set(-6, 5, -5);
    scene.add(rim);

    const preview = object.clone();
    scene.add(preview);
    const box = new THREE.Box3().setFromObject(preview);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.5);

    // Subtle ground plinth
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.15, radius * 1.22, radius * 0.08, 48),
      new THREE.MeshStandardMaterial({ color: 0x33473e, roughness: 0.9 }),
    );
    plinth.position.set(center.x, box.min.y - radius * 0.04, center.z);
    scene.add(plinth);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.05, radius * 20);
    const dist = radius * 2.55;
    camera.position.set(center.x + dist * 0.68, center.y + dist * 0.42, center.z + dist * 0.72);
    camera.lookAt(center.x, center.y - size.y * 0.04, center.z);

    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0, COVER_SIZE, COVER_SIZE);

    plinth.geometry.dispose();
    (plinth.material as THREE.Material).dispose();
    renderer.dispose();
  } catch {
    // Headless / no-WebGL fallback: clean architectural badge
    ctx.fillStyle = '#e7dfd0';
    ctx.font = '700 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, COVER_SIZE / 2, COVER_SIZE / 2);
  }
  return out;
}

export interface ExportDLCBuildingOptions {
  title: string;
  footprint?: { w: number; d: number };
  frame?: FrameStyle | null;
  /** Optional override for cover PNG bytes (used in headless tests). */
  coverPng?: Uint8Array;
}

export interface ExportedDLCCart {
  id: string;
  filename: string;
  bytes: Uint8Array;
}

/**
 * Exports a PascalBuilding designed in CityZen's Building Editor as a ready-to-play
 * pngcart DLC cart (.cart.png) that extends "cityzen".
 */
export async function exportBuildingAsDLCCart(
  building: PascalBuilding,
  opts: ExportDLCBuildingOptions,
): Promise<ExportedDLCCart> {
  const title = opts.title.trim() || 'Custom Building';
  const slug = slugOf(title);
  const id = slug.startsWith('cityzen-') ? slug : `cityzen-${slug}`;
  const modelPath = `models/${slug}.glb`;

  const { group, dispose } = buildExportGroup(building);
  try {
    const glb = await exportGLB(group);

    let coverPng = opts.coverPng;
    let frame: CartManifest['frame'];
    if (!coverPng) {
      const art = renderBuildingCover(group, title);
      const style = opts.frame === undefined ? 'pocket' : opts.frame;
      if (style) {
        const framed = drawFrame(art, style, { id, title });
        frame = framed.frame;
        coverPng = await toPng(framed.canvas);
      } else {
        coverPng = await toPng(art);
      }
    }

    const pack = {
      buildings: [
        {
          id: slug,
          name: title,
          description: 'Designed in CityZen Building Editor.',
          file: modelPath,
          footprint: opts.footprint ?? { w: 3, d: 3 },
          kind: 'residential' as const,
        },
      ],
    };

    const manifest: CartManifest = {
      id,
      title,
      version: '1.0.0',
      kind: 'dlc',
      extends: 'cityzen',
      entry: '__dlc_info.html',
      width: 640,
      height: 420,
      ...(frame ? { frame } : {}),
    };

    const files: Record<string, Uint8Array> = {
      'pack.json': strToU8(JSON.stringify(pack, null, 2)),
      [modelPath]: glb,
      '__dlc_info.html': strToU8(dlcInfoPage(title)),
    };

    const note = `This picture is a cart: it carries an expansion for cityzen. To open it, go to ${CITYZEN_DLC_REGISTRY_URL} and add this file there.`;
    const bytes = await encodeCart(coverPng, manifest, files, note);
    return { id, filename: `${id}.cart.png`, bytes };
  } finally {
    dispose();
  }
}

export interface ExportCultureDLCOptions {
  /** Cart title shown in Cart Launcher (defaults to culture.name). */
  title?: string;
  /** Cart id (defaults to "cityzen-culture-<slug>"). */
  id?: string;
  author?: string;
  version?: string;
  /** Culture & Era configuration (startYear, palette, eraRules, buildingOverrides, etc.). */
  culture: CultureConfig;
  /** Scenario-only asset files keyed by relative path (e.g. "models/insula.glb"). */
  assets?: Record<string, Uint8Array>;
  /** Models for the modern city that come along (see DLCExtras in dlcManager.ts). */
  extras?: object;
  /** Cover PNG bytes for the cartridge. */
  coverPng: Uint8Array;
  /** Optional cartridge shell frame metadata (when coverPng has been framed via drawFrame). */
  frame?: CartFrame;
}

/**
 * Packs a Year & Culture scenario configuration together with only the 3D models and
 * assets relevant to that scenario into a standalone pngcart DLC cart (.cart.png).
 */
export async function exportCultureAsDLCCart(
  opts: ExportCultureDLCOptions,
): Promise<ExportedDLCCart> {
  const title = (opts.title ?? opts.culture.name).trim() || 'Custom Culture';
  const slug = slugOf(opts.culture.id || title);
  const id = opts.id?.trim() || (slug.startsWith('cityzen-') ? slug : `cityzen-culture-${slug}`);

  return exportPackAsDLCCart({ ...opts, id, title, pack: { ...(opts.extras ? { extras: opts.extras } : {}), cultures: [opts.culture] } });
}

export interface ExportPackDLCOptions extends Pick<ExportCultureDLCOptions, 'author' | 'version' | 'assets' | 'coverPng' | 'frame'> {
  id: string;
  title: string;
  /** What goes in pack.json. */
  pack: object;
}

/** Packs a pack.json, with or without a culture, and its files into a DLC cart. */
export async function exportPackAsDLCCart(opts: ExportPackDLCOptions): Promise<ExportedDLCCart> {
  const { id, title, pack } = opts;
  const manifest: CartManifest = {
    id,
    title,
    author: opts.author,
    version: opts.version ?? '1.0.0',
    kind: 'dlc',
    extends: 'cityzen',
    entry: '__dlc_info.html',
    width: 640,
    height: 420,
    ...(opts.frame ? { frame: opts.frame } : {}),
  };

  const files: Record<string, Uint8Array> = {
    ...(opts.assets ?? {}),
    'pack.json': strToU8(JSON.stringify(pack, null, 2)),
    '__dlc_info.html': strToU8(dlcInfoPage(title)),
  };

  const note = `This picture is a cart: it carries the "${title}" expansion for cityzen. To open it, go to ${CITYZEN_DLC_REGISTRY_URL} and add this file there.`;
  const bytes = await encodeCart(opts.coverPng, manifest, files, note);
  return { id, filename: `${id}.cart.png`, bytes };
}

export function downloadDLCCart(cart: ExportedDLCCart): void {
  const blob = new Blob([cart.bytes as BlobPart], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cart.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
