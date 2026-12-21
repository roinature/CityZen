// With Vite running: QA_URL=http://127.0.0.1:5188 node scripts/check-workers.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
});
const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const { WorkerFigures } = await import('/src/world/people/WorkerFigures.ts');
  const source = await (await fetch('/src/world/people/WorkerFigures.ts')).text();
  const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
  window.qa = { WorkerFigures, T };
` }));
try {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/models/workers/*.glb', async route => { await held; await route.continue(); });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5188');
  await page.waitForFunction(() => window.qa);
  await page.evaluate(() => {
    const q = window.qa;
    const buildings = Array.from({ length: 4 }, (_, i) => ({
      id: `job-${i}`, type: 'zone_residential', density: 'low', developmentLevel: 1,
      position: { x: i * 2 + 3, z: 3 }, placedBy: 'qa', placedAt: 0,
      ...(i === 0 ? { construction: { start: 0, end: 200 } } : {}),
    }));
    q.state = { buildings, tick: 1, clock: { gameTimeMs: 100, speed: 1 }, emergencies: ['fire', 'robbery', 'medical'].map((kind, i) => ({
      id: kind, kind, buildingId: `job-${i + 1}`, respondingAtTick: 1,
    })) };
    q.crew = new q.WorkerFigures();
    q.crew.update(0, q.state);
    q.abandoned = new q.WorkerFigures();
    q.abandoned.update(0, q.state);
    q.abandoned.clear();
  });
  release();
  await page.waitForFunction(() => [...window.qa.crew.workers.values()].every(worker => worker.figure), { timeout: 30000 });
  await page.unroute('**/models/workers/*.glb');
  const validation = await page.evaluate(() => {
    const q = window.qa, T = q.T;
    const crew = [...q.crew.workers.values()];
    const before = crew.map(w => ({ time: w.mixer.time, distance: w.distance }));
    for (let i = 0; i < 30; i++) q.crew.update(.01, q.state);
    const animated = crew.every((w, i) => w.mixer.time > before[i].time && w.distance > before[i].distance);
    const walking = crew.every(w => w.phase === 'approaching' && w.actions.walk.weight > .9);
    q.state.clock.speed = 0;
    const times = crew.map(w => [w.mixer.time, w.distance, w.actions.walk.time]);
    q.crew.update(.3, q.state);
    const paused = crew.every((w, i) => w.mixer.time === times[i][0] && w.distance === times[i][1] && w.actions.walk.time === times[i][2]);
    q.state.clock.speed = 2;
    const previousDistance = crew[0].distance;
    q.crew.update(.1, q.state);
    const doubleSpeed = Math.abs(crew[0].distance - previousDistance - .098 * .2) < 1e-8;
    q.state.clock.speed = 1;
    for (let i = 0; i < 240; i++) q.crew.update(1 / 60, q.state);
    const working = crew.every(w => w.phase === 'working' && w.actions.work.weight > .99 && w.equipment.group.visible);
    const workTimes = crew.map(w => w.actions.work.time);
    q.state.clock.speed = 0;
    q.crew.update(.5, q.state);
    const workPaused = crew.every((w, i) => w.actions.work.time === workTimes[i]);
    const bounds = crew.map(w => {
      w.group.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(w.group, true);
      return { role: w.group.userData.role, height: box.max.y - box.min.y, sole: box.min.y, phase: w.phase };
    });
    // Render one of each profession close up, using the actual deployed clones.
    q.scene = new T.Scene(); q.scene.background = new T.Color(0xe4e9ed);
    q.scene.add(new T.HemisphereLight(0xffffff, 0x657580, 2));
    const sun = new T.DirectionalLight(0xfff0df, 3); sun.position.set(2, 3, 4); q.scene.add(sun);
    const roles = ['construction', 'fire', 'police', 'medical'];
    for (let i = 0; i < roles.length; i++) {
      const worker = crew.find(w => w.group.userData.role === roles[i]);
      worker.group.position.set((i - 1.5) * 0.13, 0, 0);
      worker.group.rotation.y = 0.15;
      q.scene.add(worker.group);
    }
    const ground = new T.Mesh(new T.PlaneGeometry(10, 10), new T.MeshStandardMaterial({ color: 0xc4cdd2 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.001; q.scene.add(ground);
    const camera = new T.PerspectiveCamera(30, 2, 0.001, 100);
    camera.position.set(0.02, 0.19, 0.7); camera.lookAt(0, 0.07, 0);
    const renderer = new T.WebGLRenderer({ antialias: true }); renderer.setSize(1400, 700);
    renderer.outputColorSpace = T.SRGBColorSpace;
    document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    q.renderer = renderer; q.camera = camera;
    renderer.render(q.scene, camera);
    return { bounds, animated, walking, working, paused, doubleSpeed, workPaused, abandoned: q.abandoned.group.children.length, count: crew.length };
  });
  assert.equal(validation.count, 8);
  assert.equal(validation.abandoned, 0);
  assert.ok(validation.animated && validation.walking && validation.working && validation.paused && validation.doubleSpeed && validation.workPaused);
  assert.ok(validation.bounds.every(b => (b.role === 'medical' ? b.height > .06 && b.height < .15 : Math.abs(b.height - .142) < .02) && Math.abs(b.sole) < 0.008), JSON.stringify(validation));
  const output = process.env.QA_OUTPUT || '/tmp/cityzen-workers-qa';
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/workers.png` });
  if (process.env.QA_VIDEO) {
    const bytes = await page.evaluate(async () => {
      const q = window.qa;
      const crew = [...q.crew.workers.values()];
      for (const worker of crew) {
        worker.distance = worker.workTime = 0; worker.phase = 'approaching';
        worker.actions.walk.weight = 1; worker.actions.idle.weight = worker.actions.work.weight = 0;
      }
      q.state.clock.speed = 1;
      q.camera.position.set(-.12, .19, .95); q.camera.lookAt(-.12, .07, 0);
      const chunks = [];
      const stream = q.renderer.domElement.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' });
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const done = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start();
      let start, previous;
      await new Promise(resolve => {
        function frame(now) {
          start ??= now; previous ??= now;
          q.crew.update(Math.min(.05, (now - previous) / 1000), q.state); previous = now;
          const roles = ['construction', 'fire', 'police', 'medical'];
          for (let i = 0; i < roles.length; i++) {
            const worker = crew.find(w => w.assignment.role === roles[i]);
            const delta = worker.assignment.x - worker.assignment.startX;
            const length = Math.hypot(delta, worker.assignment.z - worker.assignment.startZ);
            worker.group.position.set((i - 1.5) * .13 + delta * (worker.distance / length - 1), 0, 0);
          }
          q.renderer.render(q.scene, q.camera);
          if (now - start < 7000) requestAnimationFrame(frame); else resolve();
        }
        requestAnimationFrame(frame);
      });
      recorder.stop(); await done;
      stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()));
    });
    await fs.writeFile(`${output}/workers.webm`, Buffer.from(bytes));
  }
  const cleanup = await page.evaluate(() => {
    const q = window.qa;
    q.state.emergencies = [];
    q.crew.update(0, q.state);
    const leavingBetweenTicks = [...q.crew.workers.values()].filter(w => w.phase === 'leaving').length;
    q.state.clock.speed = 1;
    for (let i = 0; i < 240; i++) q.crew.update(1 / 60, q.state);
    const betweenTicks = q.crew.workers.size;
    q.state.clock.gameTimeMs = 200; q.state.tick++;
    q.crew.update(0, q.state);
    for (let i = 0; i < 240; i++) q.crew.update(1 / 60, q.state);
    const remaining = q.crew.group.children.length;
    q.crew.clear();
    return { leavingBetweenTicks, betweenTicks, remaining, entries: q.crew.workers.size };
  });
  assert.deepEqual(cleanup, { leavingBetweenTicks: 6, betweenTicks: 2, remaining: 0, entries: 0 });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ...validation, cleanup, screenshot: `${output}/workers.png` }, null, 2));
} finally { await browser.close(); }
