import * as THREE from 'three';
import { createGalleryCatalog } from '../src/ui/ModelGalleryCatalog.ts';

export async function load(id: string) {
  const entry = createGalleryCatalog().find((e: any) => e.id === id)!;
  return entry.create();
}
export function dump(group: THREE.Object3D) {
  const out: any[] = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  group.traverse((o: any) => {
    if (!o.isInstancedMesh) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m); m.decompose(p, q, s);
      if (o.instanceColor) o.getColorAt(i, c);
      out.push({ name: o.name, p: p.toArray().map(v => +v.toFixed(3)), s: s.toArray().map(v => +v.toFixed(3)), c: o.instanceColor ? c.getHexString() : null,
        facade: o.geometry.attributes.facade ? Array.from(o.geometry.attributes.facade.array.slice(i * 3, i * 3 + 3)) : undefined });
    }
  });
  return out;
}
export function shoot(object: THREE.Object3D, views: Array<{ yaw: number; pitch: number; zoom: number; night?: boolean }>, size = 700) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe6e4);
  const hemi = new THREE.HemisphereLight(0xeaf4ff, 0x77705f, 1.7);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  scene.add(hemi, sun, object);
  object.updateMatrixWorld(true);
  const box = new THREE.Box3();
  object.traverse((o: any) => { if (o.isMesh && o.visible) box.expandByObject(o); });
  const center = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  sun.position.copy(center).add(new THREE.Vector3(0.7, 1.4, 1).multiplyScalar(r * 2));
  sun.target.position.copy(center); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -r * 1.5, right: r * 1.5, top: r * 1.5, bottom: -r * 1.5, near: 0.1, far: r * 8 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  const camera = new THREE.PerspectiveCamera(30, 1, r / 100, r * 40);
  return views.map(({ yaw, pitch, zoom, night }) => {
    const d = r / Math.sin(15 * Math.PI / 180) / zoom;
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
    camera.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(d).add(center);
    camera.lookAt(center);
    hemi.intensity = night ? 0.25 : 1.7; sun.intensity = night ? 0.15 : 2.4;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  });
}
