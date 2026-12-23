import * as THREE from 'three';
import { PersonAvatar } from '../src/world/explore/PersonAvatar.js';
import { dressOfficer } from '../src/world/explore/PoliceOfficers.js';
import { SHOP_ITEMS, type PlayerLook } from '../src/world/explore/PlayerWallet.js';

// The explore character in what the shops sell: ?yaw=<radians> turns the row, ?zoom=<n> comes closer,
// ?at=<x> looks along the row, ?walk=1 sets them walking.
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bbbbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556655, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(3, 6, 4);
scene.add(sun);

const outfit = (id: string) => { const item = SHOP_ITEMS.find(i => i.id === id); return item?.shop === 'clothes' ? item.outfit : null; };
const hair = (id: string) => { const item = SHOP_ITEMS.find(i => i.id === id); return item?.shop === 'barber' ? item.hair : {}; };
const looks: Array<PlayerLook | null> = [
  null,
  { outfit: outfit('outfit-navy'), hair: hair('hair-black'), tattoos: ['anchor', 'bands'], clean: 1, gun: 'pistol' },
  { outfit: outfit('outfit-track'), hair: hair('hair-buzz'), tattoos: ['star', 'tear', 'rose'], clean: 1, gun: 'smg' },
  { outfit: outfit('outfit-white'), hair: hair('hair-blond'), tattoos: [], clean: 0.2, gun: 'rifle' },
  { outfit: outfit('outfit-leather'), hair: hair('hair-blue'), tattoos: ['rose'], clean: 1, gun: 'shotgun' },
  { outfit: null, hair: hair('hair-crop'), tattoos: [], clean: 0, gun: 'revolver' },
];
const yaw = Number(params.get('yaw') ?? -Math.PI / 2);
const avatars = looks.map((look, i) => {
  const avatar = new PersonAvatar(() => {});
  avatar.setLook(look);
  avatar.group.position.x = (i - (looks.length - 1) / 2) * 0.13;
  avatar.group.rotation.y = yaw;
  scene.add(avatar.group);
  return avatar;
});
// A police officer at the end of the row.
const officer = new PersonAvatar(() => {});
dressOfficer(officer);
officer.group.position.x = (looks.length - (looks.length - 1) / 2) * 0.13;
officer.group.rotation.y = yaw;
scene.add(officer.group);
avatars.push(officer);
const zoom = Number(params.get('zoom') ?? 1), at = Number(params.get('at') ?? 0), up = Number(params.get('up') ?? 0.085);
const camera = new THREE.PerspectiveCamera(30, 1100 / 560, 0.005, 50);
camera.position.set(at, up + 0.02 / zoom, 0.75 / zoom);
camera.lookAt(at, up, 0);
const walk = params.has('walk');
let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const avatar of avatars) avatar.update(dt, walk ? dt * 0.2 : 0, null);
  renderer.render(scene, camera);
});
