// Browser harness for the Explore character (PersonAvatar inside WalkTraveller).
// With Vite running: node scripts/check-explore-avatar.mjs
// Env: QA_URL (default http://127.0.0.1:5173), PLAYWRIGHT_MODULE, CHROME_PATH, QA_OUTPUT.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('**/src/main.ts*', r => r.fulfill({ contentType: 'text/javascript', body: `
  const { WalkTraveller } = await import('/src/world/explore/WalkTraveller.ts');
  const source = await (await fetch('/src/world/explore/PersonAvatar.ts')).text();
  const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
  window.qa = { WalkTraveller, T };
` }));
const MODEL = '**/models/explorer/explorer.glb';
try {
  // A failed load keeps the procedural stand-in.
  await page.route(MODEL, r => r.abort());
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  await page.evaluate(() => {
    const q = window.qa;
    q.failed = new q.WalkTraveller();
    q.world = {
      size: 100, surfaceAt: () => 'sidewalk', onSidewalk: () => true, groundY: () => 0.06,
      obstacles: { hits: () => false, walkableTopAt: () => -Infinity, entranceNear: () => null, entrances: [] },
      traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
      boats: { nearestRideable: () => null },
      onFootstep() {},
    };
    q.idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
  });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => window.qa.failed.fallback.visible && !window.qa.failed.avatar.figure), 'Failed load keeps the fallback');
  await page.evaluate(() => window.qa.failed.dispose());
  await page.unroute(MODEL);

  // Delayed load, with one traveller abandoned mid-load and one already out in the city.
  let release;
  const held = new Promise(r => { release = r; });
  await page.route(MODEL, async r => { await held; await r.continue(); });
  await page.evaluate(() => {
    const q = window.qa;
    q.scene = new q.T.Scene();
    q.abandoned = new q.WalkTraveller(); q.abandoned.dispose();
    q.walker = new q.WalkTraveller(); q.walker.setView(1);
    q.walker.place(q.world, 30, 40, true); q.walker.face(1.1);
    q.walker.update(1 / 60, q.idle, q.world);
    q.scene.add(q.walker.object); q.scene.updateMatrixWorld(true);
  });
  release();
  await page.waitForFunction(() => window.qa.walker.avatar.figure);
  const loaded = await page.evaluate(() => {
    const q = window.qa, t = q.walker, a = t.avatar;
    q.scene.updateMatrixWorld(true);
    const at = a.group.getWorldPosition(new q.T.Vector3());
    const bounds = new q.T.Box3().setFromObject(a.group, true);
    const meshes = [];
    a.group.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    return {
      fallbackHidden: !t.fallback.visible,
      firstPersonHidden: !t.figure.visible,
      abandonedEmpty: q.abandoned.avatar.group.children.length === 0,
      playerOffset: Math.hypot(at.x - t.x, at.z - t.z),
      groundedError: Math.abs(at.y - t.object.position.y),
      height: bounds.max.y - bounds.min.y,
      soles: bounds.min.y - at.y,
      castsShadow: meshes.some(m => m.castShadow),
      meshes: meshes.length,
    };
  });
  assert.ok(loaded.fallbackHidden && loaded.firstPersonHidden && loaded.abandonedEmpty, JSON.stringify(loaded));
  assert.ok(loaded.playerOffset < 0.03, `The figure stays at the player after delayed loading, offset=${loaded.playerOffset}`);
  assert.ok(loaded.groundedError < 0.03, `The figure stands at the player, error=${loaded.groundedError}`);
  assert.ok(Math.abs(loaded.height - 0.142 * 1.1) < 0.004, `Explore height is the crowd height times 1.1, got ${loaded.height}`);
  assert.ok(Math.abs(loaded.soles) < 0.003, `Soles on the ground, off by ${loaded.soles}`);
  assert.ok(loaded.meshes > 0 && !loaded.castsShadow);

  const movement = await page.evaluate(() => {
    const q = window.qa, t = q.walker, a = t.avatar, dt = 1 / 120;
    function travel(input, seconds) {
      let moved = 0;
      const phase = a.phase;
      for (let i = 0; i < seconds / dt; i++) {
        const x = t.x, z = t.z;
        t.update(dt, { ...q.idle, ...input }, q.world);
        moved += Math.hypot(t.x - x, t.z - z);
      }
      return { moved, phase: a.phase - phase, gait: a.gait, moving: a.moving };
    }
    t.setView(0); // From behind: through the eyes the body keeps facing ahead.
    const walk = travel({ forward: true }, 1);
    const run = travel({ forward: true, shift: true }, 1);
    const heading = t.heading;
    const reverse = travel({ back: true }, 1.5);
    // Walking towards the camera turns the body round and leaves the camera be.
    reverse.facing = Math.cos(t.yaw - heading); reverse.cameraTurned = t.heading - heading;
    const sideways = travel({ left: true }, 0.5);
    sideways.facing = Math.sin(t.yaw - heading);
    const stopped = travel({}, 1);
    // A drag while standing circles the camera and leaves the body be.
    const body = t.yaw, shot = { position: new q.T.Vector3(), look: new q.T.Vector3(), rigid: false };
    t.shot(0, shot);
    const from = shot.position.clone();
    t.update(dt, { ...q.idle, lookX: Math.PI / 0.005 }, q.world); t.shot(0, shot);
    const orbit = { body: t.yaw - body, middle: Math.hypot((from.x + shot.position.x) / 2 - t.x, (from.z + shot.position.z) / 2 - t.z), apart: from.distanceTo(shot.position) };
    t.update(dt, { ...q.idle, lookX: -Math.PI / 0.005 }, q.world);
    q.world.obstacles.hits = () => true;
    const blocked = travel({ forward: true }, 0.5);
    q.world.obstacles.hits = () => false;
    t.update(dt, { ...q.idle, forward: true, action: true }, q.world);
    const airborne = t.airborne;
    const before = a.phase;
    for (let i = 0; i < 10; i++) t.update(dt, { ...q.idle, forward: true }, q.world);
    const jumpPhase = a.phase - before;
    for (let i = 0; i < 240; i++) t.update(dt, q.idle, q.world);
    return { walk, run, reverse, sideways, orbit, stopped, blocked, airborne, jumpPhase, landed: !t.airborne };
  });
  assert.ok(movement.run.moved > movement.walk.moved * 2);
  assert.ok(movement.walk.phase > 0, 'Walking forward advances the gait');
  assert.ok(movement.walk.gait < 0.01, `Walking is a pure walk, with no jog mixed in (${movement.walk.gait})`);
  assert.ok(movement.run.gait > 1.9, `Shift is a full run (${movement.run.gait})`);
  assert.ok(movement.run.gait > movement.walk.gait, `Running picks a faster gait (${movement.walk.gait} -> ${movement.run.gait})`);
  assert.ok(movement.reverse.phase > 0 && movement.reverse.facing < -0.999 && movement.reverse.cameraTurned === 0, 'S walks towards the camera, facing it');
  assert.ok(movement.sideways.facing > 0.999, 'A walks to the left of the view');
  assert.ok(movement.orbit.body === 0 && movement.orbit.middle < 1e-6 && movement.orbit.apart > 1, `A drag circles the camera round the standing figure (${JSON.stringify(movement.orbit)})`);
  assert.ok(movement.stopped.moving < 0.01, 'Stopping settles into standing');
  assert.equal(movement.blocked.moved, 0); assert.equal(movement.blocked.phase, 0);
  assert.ok(movement.airborne && movement.jumpPhase === 0 && movement.landed, 'Jumps hold the gait');

  // A rendered preview through the actual Behind camera.
  await page.evaluate(() => {
    const q = window.qa, T = q.T;
    q.renderer = new T.WebGLRenderer({ antialias: true }); q.renderer.setSize(1280, 900);
    q.renderer.outputColorSpace = T.SRGBColorSpace;
    q.scene = new T.Scene(); q.scene.background = new T.Color(0x253443);
    q.scene.add(q.walker.object, new T.HemisphereLight(0xffffff, 0x667788, 3));
    const sun = new T.DirectionalLight(0xffeedd, 3); sun.position.set(1, 3, 2); q.scene.add(sun);
    q.walker.setView(0); q.walker.place(q.world, 5, 5, true);
    for (let i = 0; i < 30; i++) q.walker.update(1 / 60, { ...q.idle, forward: true }, q.world);
    q.camera = new T.PerspectiveCamera(40, 1280 / 900, 0.03, 3000);
    const shot = { position: new T.Vector3(), look: new T.Vector3(), rigid: false };
    q.walker.shot(0, shot); q.camera.position.copy(shot.position); q.camera.lookAt(shot.look);
    q.scene.updateMatrixWorld(true); q.camera.updateMatrixWorld(true);
    const centre = q.walker.avatar.group.getWorldPosition(new T.Vector3()).project(q.camera);
    if (Math.abs(centre.x) > 1 || Math.abs(centre.y) > 1 || centre.z > 1 || centre.z < -1) throw new Error('The figure is outside the Behind camera');
    document.body.replaceChildren(q.renderer.domElement); q.renderer.render(q.scene, q.camera);
  });
  const output = process.env.QA_OUTPUT || '/tmp/cityzen-explore-avatar-qa';
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/avatar.png` });
  // Towards the Behind camera, after a drag: the face, through the game's own shot.
  await page.evaluate(() => {
    const q = window.qa, t = q.walker, shot = { position: new q.T.Vector3(), look: new q.T.Vector3(), rigid: false };
    t.place(q.world, 5, 5, true);
    for (let i = 0; i < 60; i++) t.update(1 / 60, { ...q.idle, back: true, lookX: i < 20 ? 5 : 0, lookY: i < 20 ? -2 : 0 }, q.world);
    t.shot(0, shot); q.camera.position.copy(shot.position); q.camera.lookAt(shot.look);
    q.renderer.render(q.scene, q.camera);
  });
  await page.screenshot({ path: `${output}/face.png` });
  // Close-ups from the front quarter: standing, walking and running.
  for (const [name, input] of [['idle', {}], ['walk', { forward: true }], ['run', { forward: true, shift: true }]]) {
    await page.evaluate(input => {
      const q = window.qa, t = q.walker;
      q.walker.place(q.world, 5, 5, true);
      for (let i = 0; i < 100; i++) t.update(1 / 60, { ...q.idle, ...input }, q.world);
      const at = t.avatar.group.getWorldPosition(new q.T.Vector3());
      const fx = Math.cos(t.yaw), fz = -Math.sin(t.yaw);
      q.camera.position.set(at.x + fx * 0.2 - fz * 0.2, at.y + 0.12, at.z + fz * 0.2 + fx * 0.2);
      q.camera.lookAt(at.x, at.y + 0.078, at.z);
      q.renderer.render(q.scene, q.camera);
    }, input);
    await page.screenshot({ path: `${output}/${name}.png` });
  }

  // Re-entering Explore reuses the shared, already loaded character.
  await page.evaluate(() => { const q = window.qa; q.walker.dispose(); q.next = new q.WalkTraveller(); });
  await page.waitForFunction(() => window.qa.next.avatar.figure);
  assert.ok(await page.evaluate(() => !window.qa.next.fallback.visible), 'Re-entry reuses the shared character');
  await page.evaluate(() => window.qa.next.dispose());
  const unexpected = errors.filter(e => !/explorer\.glb|ERR_FAILED|Failed to load resource/.test(e));
  assert.deepEqual(unexpected, []);
  const summary = { ...loaded, ...movement, loadFailureFallback: true, disposedDuringLoad: true, reentry: true, errors: unexpected };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser.close();
}
