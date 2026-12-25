// Every Rocketbox crowd figure side by side, to check a bake.
// ?clip= index into each body's clips (default 0), ?phase= 0 to 1 (the fall ends at 0.97), ?turn= radians, ?from= and ?count= figures.
// ?faces= a height in metres to look closely at.
import * as THREE from 'three';
import { createFigure, loadPeople, setFrame, upload } from '../src/world/people/PeopleFigures.js';

const params = new URLSearchParams(location.search);
const number = (key: string, fallback: number) => Number(params.get(key) ?? fallback);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bbbbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x667766, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(2, 4, 5);
scene.add(sun, new THREE.GridHelper(20, 40, 0x556666, 0x779999));

// In metres: the reference height in, the reference height out.
const people = await loadPeople(1.81, 'rocketbox-crowd');
const from = number('from', 0), count = Math.min(number('count', 16), people.data.figures.length - from);
const perRow = Math.min(8, count), rows = Math.ceil(count / perRow);
for (let i = 0; i < count; i++) {
  const figure = createFigure(people, from + i, 1);
  const clips = people.data.bodies[people.data.figures[from + i].body].clips!;
  setFrame(figure.attributes.frame, 0, clips[Math.min(number('clip', 0), clips.length - 1)], number('phase', 0));
  const row = Math.floor(i / perRow);
  figure.mesh.setMatrixAt(0, new THREE.Matrix4().makeRotationY(number('turn', 0.4))
    .setPosition((i % perRow - (perRow - 1) / 2) * 1.1, (rows - 1 - row) * 2.1, 0));
  upload(figure, 1);
  scene.add(figure.mesh);
}
const width = perRow * 1.1 + 0.4, height = rows * 2.1 + 0.2;
const view = Math.max(height, width * 9 / 16);
const camera = new THREE.OrthographicCamera(-view * 8 / 9, view * 8 / 9, view / 2, -view / 2, 0.1, 50);
if (params.has('faces')) { camera.zoom = 5; camera.updateProjectionMatrix(); }
camera.position.set(0, params.has('faces') ? number('faces', 1.6) : height / 2 - 0.1, 10);
renderer.render(scene, camera);
(window as { ready?: boolean }).ready = true;
