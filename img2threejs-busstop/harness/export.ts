import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { createBusStopShelterModel } from '../src/createObjectModel';
import spec from '../object-sculpt-spec.json';

// Bakes the procedural bus stop into a game-ready GLB: one plain PBR material per part family, a small JPEG frit
// texture on the glass, no pavement slab, no per-node spec bloat. Metres, Y-up, base at Y=0, front open toward +Z.
const out: Record<string, unknown> = {};
const model = createBusStopShelterModel();

async function main() {
  const specMats = new Map<string, any>((spec as any).materials.map((m: any) => [m.id, m]));
  // wait for the async albedo maps of the glass panes
  const glassIds = ['glass-frit-1', 'glass-frit-2', 'glass-frit-3', 'glass-frit'];
  const meshes: THREE.Mesh[] = [];
  model.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const ready = () => meshes.every(m => {
    const id = (m.userData.sculptComponent?.material as string) ?? '';
    if (!glassIds.includes(id)) return true;
    const img = (m.material as THREE.MeshPhysicalMaterial).map?.image as HTMLImageElement | undefined;
    return !!img && img.width > 0;
  });
  for (let i = 0; i < 600 && !ready(); i++) await new Promise(r => setTimeout(r, 50));
  if (!ready()) throw new Error('glass maps did not load');

  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const glassTex = new Map<string, THREE.CanvasTexture>();
  const materialFor = (id: string, source: THREE.Material): THREE.MeshStandardMaterial => {
    const hit = mats.get(id); if (hit) return hit;
    const s = specMats.get(id);
    let m: THREE.MeshStandardMaterial;
    if (glassIds.includes(id)) {
      const img = (source as THREE.MeshPhysicalMaterial).map!.image as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = 384; canvas.height = 512;
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = true; tex.userData.mimeType = 'image/jpeg';
      glassTex.set(id, tex);
      m = new THREE.MeshStandardMaterial({ name: id, map: tex, color: 0xffffff, roughness: 0.2, metalness: 0,
        transparent: true, opacity: 0.62, depthWrite: false });
    } else {
      m = new THREE.MeshStandardMaterial({ name: id, color: new THREE.Color(s.albedo.dominant),
        roughness: s.roughness.base, metalness: s.metalness.base });
    }
    mats.set(id, m); return m;
  };

  // build a clean export tree
  const exportRoot = new THREE.Group(); exportRoot.name = 'bus-stop';
  let tris = 0;
  const copy = (src: THREE.Object3D, parent: THREE.Object3D) => {
    const id = src.userData.sculptComponent?.id as string | undefined;
    let node: THREE.Object3D;
    if (src instanceof THREE.Mesh && id && id !== 'root') {
      const mesh = new THREE.Mesh(src.geometry.clone(), materialFor(src.userData.sculptComponent.material, src.material as THREE.Material));
      mesh.castShadow = mesh.receiveShadow = true;
      node = mesh;
      tris += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    } else node = new THREE.Group();   // the pavement slab (root) becomes an empty parent
    node.name = id ?? src.name;
    node.position.copy(src.position); node.quaternion.copy(src.quaternion); node.scale.copy(src.scale);
    parent.add(node);
    for (const c of src.children) copy(c, node);
  };
  copy(model, exportRoot);
  exportRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(exportRoot);
  out.bounds = { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new THREE.Vector3()).toArray() };
  out.triangles = tris; out.materials = [...mats.keys()];
  let nodes = 0; exportRoot.traverse(() => nodes++); out.nodes = nodes;

  const buf: ArrayBuffer = await new Promise((res, rej) =>
    new GLTFExporter().parse(exportRoot, r => res(r as ArrayBuffer), rej, { binary: true, onlyVisible: true }));
  out.bytes = buf.byteLength;
  for (const [name, body] of [['bus-stop.glb', buf], ['bake.json', JSON.stringify(out)]] as const) {
    const response = await fetch(`/save?name=${name}`, { method: 'POST', body });
    if (!response.ok) throw new Error(`Could not save ${name}: ${response.status}`);
  }
  (window as any).__done = out;
}
main().catch(e => { (window as any).__done = { error: String(e) }; });
