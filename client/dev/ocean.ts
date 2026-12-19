import * as THREE from 'three';
import { Ocean } from '../src/world/Ocean.js';
import { createBoatMesh, type BoatKind } from '../src/world/BoatManager.js';
import { setupLighting } from '../src/scene/LightingSetup.js';
import { PostProcessing } from '../src/scene/PostProcessing.js';
// The sea with boats under way, stepped a fixed time so pictures can be compared.
// ?kind=yacht&v=1.5&turn=0.3&t=8 and the camera at x,y,z off the boat; ?low for the phone version; ?run to keep going.
const q = new URLSearchParams(location.search);
const n = (k: string, d: number) => Number(q.get(k) ?? d);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xcfdbe6, 100, 400);
const lighting = setupLighting(scene, renderer); lighting.setNight(q.has('night'));
for (let i = 0; i < 100; i++) lighting.update(0.05);
const ocean = new Ocean(scene, q.has('low'));
const water = new Uint8Array(128 * 128).fill(1);
for (let z = 0; z < 128; z++) for (let x = 0; x < n('land', 0); x++) water[z * 128 + x] = 0;
ocean.setWater(water, 128, 128, -64, -64); ocean.setVisible(true);
const SIZE: Record<BoatKind, [number, number]> = { cargo: [3.2, 1.09], ferry: [0.96, 0.28], sailboat: [0.66, 0.2], yacht: [0.72, 0.22], fishing: [0.7, 0.24] };
const boat = (kind: BoatKind, x: number, z: number, yaw: number, v: number, turn = 0) => {
  const { group, wake } = createBoatMesh(kind); wake.visible = false; scene.add(group);
  return { kind, group, x, z, yaw, v, turn };
};
const kind = (q.get('kind') ?? 'yacht') as BoatKind;
const main = boat(kind, 20, 20, 0, n('v', 1.5), n('turn', 0));
const fleet = [main];
if (q.has('fleet')) fleet.push(boat('ferry', 21, 23, 0.5, 0.8), boat('cargo', 27, 17, Math.PI, 0.55), boat('sailboat', 22, 18.5, -0.4, 0.45), boat('fishing', 26, 23, 2.4, 0.6));
const camera = new THREE.PerspectiveCamera(n('fov', 40), 1280 / 760, 0.05, 3000);
const post = new PostProcessing(renderer, 4); post.setSize(1280, 760);
const up = new THREE.Vector3();
function frame(dt: number) {
  for (const b of fleet) {
    b.yaw += b.turn * dt; b.x += Math.cos(b.yaw) * b.v * dt; b.z -= Math.sin(b.yaw) * b.v * dt;
    b.group.position.set(b.x, ocean.heightAt(b.x, b.z), b.z); b.group.rotation.y = b.yaw;
    const [l, w] = SIZE[b.kind];
    ocean.stir({ id: fleet.indexOf(b), x: b.x, z: b.z, yaw: b.yaw, v: b.v, halfLength: l / 2, halfBeam: w / 2 });
  }
  const f = up.set(Math.cos(main.yaw), 0, -Math.sin(main.yaw));
  const [a, h, s] = [n('x', -1.6), n('y', 0.62), n('z', 0)];
  camera.position.set(main.x + f.x * a - f.z * s, h, main.z + f.z * a + f.x * s);
  camera.lookAt(main.x + f.x * n('ahead', 1.2), n('ty', 0.05), main.z + f.z * n('ahead', 1.2));
  ocean.update(dt, camera, lighting, renderer);
}
for (let t = 0; t < n('t', 8); t += 1 / 60) frame(1 / 60);
post.render(scene, camera); document.title = 'ready';
if (q.has('run')) {
  const gl = renderer.getContext(); const px = new Uint8Array(4); let k = 0; const t0 = performance.now();
  const go = () => { frame(1 / 60); post.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (++k < 240) go(); else document.title = `${((performance.now() - t0) / 240).toFixed(2)} ms a frame`; };
  go();
}
