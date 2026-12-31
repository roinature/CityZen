import * as THREE from 'three';
import { PersonAvatar } from '../src/world/explore/PersonAvatar.js';
import { createGun, loadGunModel } from '../src/world/explore/PlayerAppearance.js';
import type { GunShape, PlayerLook } from '../src/world/explore/PlayerWallet.js';

// How the guns are held: a row per gun, a column per view. ?mode=carry|aim|guns, ?guns=<comma list of names below>,
// ?views=<comma list of side,front,left,top,eye>, ?w=<cell width>.
const GUNS: Record<string, [GunShape, string?]> = {
  glock17: ['pistol'], glock19: ['pistol', 'models/glock-19/glock-19.glb'],
  korth: ['revolver'], peacemaker: ['revolver', '/__dev_dlc/wild-west/models/peacemaker-revolver.glb'],
  navy: ['revolver', '/__dev_dlc/wild-west/models/blued-navy-revolver.glb'], engraved: ['revolver', '/__dev_dlc/wild-west/models/engraved-navy-revolver.glb'],
  uzi: ['smg'], ak: ['rifle'], lever: ['rifle', '/__dev_dlc/wild-west/models/lever-action-rifle.glb'],
  hk416: ['hk416'], m4: ['hk416', 'models/m4-carbine/m4-carbine.glb'], pulse: ['hk416', '/__dev_dlc/cyberpunk-2099/models/pulse-carbine.glb'],
  pump: ['shotgun'], walnut: ['shotgun', 'models/walnut-pump-shotgun/walnut-pump-shotgun.glb'],
  combat: ['shotgun', 'models/combat-shotgun/combat-shotgun.glb'], breacher: ['shotgun', 'models/breacher-shotgun/breacher-shotgun.glb'],
  riot: ['shotgun', '/__dev_dlc/cyberpunk-2099/models/riot-shotgun.glb'], boarding: ['shotgun', '/__dev_dlc/abyssal-reef/models/boarding-shotgun.glb'],
  awm: ['sniper'], marksman: ['sniper', '/__dev_dlc/ww2-times/models/marksman-rifle.glb'],
};
const params = new URLSearchParams(location.search);
const mode = params.get('mode') ?? 'aim';
const names = (params.get('guns') ?? Object.keys(GUNS).join(',')).split(',');
const views = mode === 'guns' ? ['gun'] : (params.get('views') ?? 'side,left,front,top').split(',');
const W = Number(params.get('w') ?? (mode === 'guns' ? 1100 : 380)), H = Math.round(W * (mode === 'guns' ? 0.42 : 0.8));
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W * views.length, H * names.length);
renderer.setScissorTest(true);
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const at: Record<string, [number, number, number]> = { side: [0.1, 0.15, 1], left: [0.3, 0.15, -1], front: [1, 0.1, 0.12], top: [0.15, 1, 0.01] };
for (const [row, name] of names.entries()) {
  const [shape, model] = GUNS[name];
  await loadGunModel(shape, model);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bbbcb);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x887766, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(2, 5, 3);
  scene.add(sun);
  const put = (col: number, camera: THREE.Camera) => {
    const y = H * (names.length - 1 - row);
    renderer.setViewport(W * col, y, W, H);
    renderer.setScissor(W * col, y, W, H);
    renderer.render(scene, camera);
  };
  if (mode === 'guns') {
    // From the side with a 5 cm grid (red at the grip), to read a gun's points off.
    const gun = createGun(shape, model);
    scene.add(gun);
    const box = new THREE.Box3().setFromObject(gun);
    for (let i = -10; i <= 24; i++) for (const upright of [true, false]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(upright ? 0.0008 : 3, upright ? 3 : 0.0008, 0.0001), new THREE.MeshBasicMaterial({ color: i ? (i % 2 ? 0x7799aa : 0x446677) : 0xff0000 }));
      line.position.set(upright ? i * 0.05 : 0, upright ? 0 : i * 0.05, -0.2);
      scene.add(line);
    }
    const mid = (box.min.x + box.max.x) / 2, half = 0.62;
    const camera = new THREE.OrthographicCamera(-half, half, half * H / W, -half * H / W, 0.01, 10);
    camera.position.set(mid, 0.02, 2);
    camera.lookAt(mid, 0.02, 0);
    put(0, camera);
    console.log(name, 'x', box.min.x.toFixed(3), box.max.x.toFixed(3), 'y', box.min.y.toFixed(3), box.max.y.toFixed(3));
    continue;
  }
  const look: PlayerLook = { outfit: null, hair: {}, tattoos: [], clean: 1, gun: shape, gunModel: model ?? null };
  const avatar = await new Promise<PersonAvatar>(done => { const a: PersonAvatar = new PersonAvatar(() => done(a)); a.setLook(look); });
  await new Promise(done => setTimeout(done, 700)); // The player's own body arrives after the first.
  scene.add(avatar.group);
  const aim = mode === 'aim' ? 1 : 0;
  for (let i = 0; i < 90; i++) avatar.update(1 / 60, 0, null, 1, 0, 0, aim);
  const pitch = Number(params.get('pitch') ?? 0);
  const way = new THREE.Vector3(Math.cos(pitch), Math.sin(pitch), 0);
  if (aim) avatar.aimGun(way, 1);
  for (const [col, view] of views.entries()) {
    const camera = new THREE.PerspectiveCamera(view === 'eye' ? 40 : 26, W / H, 0.006, 50);
    const focus = new THREE.Vector3(0.018, 0.122, 0);
    if (view === 'eye' && 'sightEye' in avatar) {
      const eye = new THREE.Vector3();
      (avatar as unknown as { setSighted(on: boolean): void }).setSighted(true);
      (avatar as unknown as { sightEye(out: THREE.Vector3): boolean }).sightEye(eye);
      camera.position.copy(eye);
      camera.lookAt(eye.clone().add(way));
      camera.near = 0.012;
      camera.updateProjectionMatrix();
    } else {
      camera.position.copy(focus).add(new THREE.Vector3(...(at[view] ?? at.side)).normalize().multiplyScalar(0.27));
      camera.lookAt(focus);
    }
    put(col, camera);
  }
  avatar.dispose();
}
document.title = 'ready';
