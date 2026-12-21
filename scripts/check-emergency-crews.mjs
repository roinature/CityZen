// With Vite running: QA_URL=http://127.0.0.1:5188 node scripts/check-emergency-crews.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const output = process.env.QA_OUTPUT || '/tmp/cityzen-emergency-crews-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const { WorkerFigures } = await import('/src/world/people/WorkerFigures.ts');
  const { createServiceVehicleMesh } = await import('/src/world/ServiceVehicles.ts');
  const { loadFireTruck } = await import('/src/world/FireTruck.ts');
  const { loadPoliceCar } = await import('/src/world/PoliceCar.ts');
  const { createConstructionTruck, loadConstructionTruck } = await import('/src/world/ConstructionTruck.ts');
  const { createContactShadow } = await import('/src/world/CarManager.ts');
  const { bodyExtents } = await import('/src/world/VehicleExtents.ts');
  const source = await (await fetch('/src/world/people/WorkerFigures.ts')).text();
  const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
  await Promise.all([loadFireTruck(), loadPoliceCar(), loadConstructionTruck()]);
  window.qa = { WorkerFigures, createServiceVehicleMesh, createConstructionTruck, createContactShadow, bodyExtents, T };
` }));
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5188');
  await page.waitForFunction(() => window.qa);
  const results = [];
  for (const kind of (process.env.QA_KIND ? [process.env.QA_KIND] : ['fire', 'police', 'ambulance', 'construction'])) {
    await page.evaluate(async kind => {
      const q = window.qa, T = q.T;
      q.crew?.clear();
      const incidentKind = kind === 'police' ? 'robbery' : kind === 'ambulance' ? 'medical' : 'fire';
      q.state = { id: kind, tick: 1, clock: { gameTimeMs: 100, speed: 1 }, buildings: [
        { id: 'target', type: 'zone_residential', density: 'low', developmentLevel: 1, position: { x: 5, z: 5 } },
        { id: 'road', type: 'road_street', position: { x: 5, z: 4 } },
      ], emergencies: [{ id: 'incident', kind: incidentKind, buildingId: 'target', respondingAtTick: 1 }] };
      q.jobId = kind === 'construction' ? 'construction:target' : 'incident';
      if (kind === 'construction') { q.state.emergencies = []; q.state.buildings[0].construction = { start: 0, end: 1000, crewPending: true }; }
      q.crew = new q.WorkerFigures(); q.control = q.crew.vehicleControl();
      q.crew.update(0, q.state);
      q.vehicle = kind === 'construction' ? q.createConstructionTruck(q.createContactShadow) : q.createServiceVehicleMesh(kind).group;
      if (kind !== 'ambulance' && kind !== 'construction') {
        const expected = kind === 'fire' ? 'fire-truck' : 'police-car';
        const until = performance.now() + 10000;
        while (q.vehicle.name !== expected && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
      }
      // Inspect the actual controller's pivots without creating a second door rig in Vite's HMR graph.
      q.doors = () => ({ pivots: new Map(q.vehicle.children.filter(o => o.name.startsWith('crew-door-') || o.name.startsWith('door-')).map(o => [o.name, o])) });
      q.vehicle.scale.setScalar(kind === 'construction' ? .65 : 1); q.vehicle.position.set(5.45, .02, 4.65);
      q.snapshot = { id: 123, incidentId: q.jobId, ...(kind === 'construction' ? { siteId: 'target' } : {}), kind, mesh: q.vehicle, x: 5.45, z: 4.65, yaw: 0, ...q.bodyExtents(q.vehicle) };
      q.accepted = q.control.deploy(q.snapshot);
      q.scene = new T.Scene(); q.scene.background = new T.Color(0xd9e4eb);
      q.scene.add(q.vehicle, q.crew.group, new T.HemisphereLight(0xffffff, 0x63727b, 2));
      const sun = new T.DirectionalLight(0xfff0df, 3); sun.position.set(4, 8, 5); q.scene.add(sun);
      const ground = new T.Mesh(new T.PlaneGeometry(30, 30), new T.MeshStandardMaterial({ color: 0xa7b0b5 }));
      ground.rotation.x = -Math.PI / 2; ground.position.set(5.5, -.001, 4.8); q.scene.add(ground);
      const kerb = new T.Mesh(new T.BoxGeometry(1.2, .035, .26), new T.MeshStandardMaterial({ color: 0xd0ccc2 }));
      kerb.position.set(5.5, .0175, 4.87); q.scene.add(kerb);
      const marker = new T.Mesh(new T.RingGeometry(.035, .042, 24), new T.MeshBasicMaterial({ color: 0xe06438, side: T.DoubleSide }));
      marker.rotation.x = -Math.PI / 2; marker.position.set(5.5, .037, 4.95); q.scene.add(marker);
      q.camera = new T.PerspectiveCamera(34, 1200 / 750, .01, 100);
      q.camera.position.set(6.3, .66, 5.7); q.camera.lookAt(5.5, .08, 4.77);
      q.renderer?.dispose();
      q.renderer = new T.WebGLRenderer({ antialias: true }); q.renderer.setSize(1200, 750);
      q.renderer.outputColorSpace = T.SRGBColorSpace;
      document.body.replaceChildren(q.renderer.domElement); document.body.style.margin = '0';
    }, kind);
    await page.waitForFunction(() => window.qa.crew.workers.size === 2 && [...window.qa.crew.workers.values()].every(w => w.figure));
    const exiting = await page.evaluate(() => {
      const q = window.qa;
      q.crew.update(.12, q.state);
      const rig = q.doors();
      q.renderer.render(q.scene, q.camera);
      const workers = [...q.crew.workers.values()];
      return { accepted: q.accepted, count: workers.length, phases: workers.map(w => w.phase),
        open: [...rig.pivots.values()].some(p => Math.abs(p.rotation.y) > .2),
        panels: [...rig.pivots.values()].reduce((n, p) => n + p.children.length, 0),
        associated: workers.every(w => w.assignment.vehicle.id === q.snapshot.id),
        bodyName: q.vehicle.name };
    });
    assert.ok(exiting.accepted && exiting.associated && exiting.open && exiting.panels > 0, JSON.stringify(exiting));
    assert.deepEqual(exiting.phases, ['disembarking', 'disembarking']);
    await page.screenshot({ path: `${output}/${kind}-exit.png` });
    const working = await page.evaluate(() => {
      const q = window.qa;
      let frames = 0;
      while (!q.control.working(q.jobId) && frames++ < 1800) q.crew.update(1 / 60, q.state);
      for (let i = 0; i < 30; i++) q.crew.update(1 / 60, q.state);
      q.renderer.render(q.scene, q.camera);
      const rig = q.doors();
      const before = [...q.crew.workers.values()].map(w => [w.distance, w.transition, w.mixer.time]);
      q.state.clock.speed = 0; q.crew.update(.5, q.state);
      const paused = [...q.crew.workers.values()].every((w, i) => [w.distance, w.transition, w.mixer.time].every((v, j) => v === before[i][j]));
      q.state.clock.speed = 1;
      q.crew.update(0, q.state, true);
      const transportHidden = [...q.crew.workers.values()].every(w => !w.group.visible);
      q.crew.update(0, q.state, false);
      return { transportHidden, frames, working: q.control.working(q.jobId), paused,
        tools: [...q.crew.workers.values()].every(w => w.equipment.group.visible),
        doorsClosed: [...rig.pivots.values()].every(p => Math.abs(p.rotation.y) < 1e-8),
        vehicleStill: q.vehicle.position.x === 5.45 && q.vehicle.position.z === 4.65 };
    });
    assert.ok(working.working && working.tools && working.paused && working.doorsClosed && working.vehicleStill && working.transportHidden, JSON.stringify(working));
    await page.screenshot({ path: `${output}/${kind}-work.png` });
    if (process.env.QA_VIDEO && kind === (process.env.QA_KIND || 'fire')) {
      const bytes = await page.evaluate(async () => {
        const q = window.qa;
        for (const worker of q.crew.workers.values()) {
          worker.phase = 'disembarking'; worker.distance = worker.workTime = 0;
          worker.transition = -worker.assignment.vehicle.delay;
          worker.actions.idle.weight = 1; worker.actions.walk.weight = worker.actions.work.weight = 0;
        }
        const stream = q.renderer.domElement.captureStream(24), chunks = [];
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' });
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        const done = new Promise(resolve => { recorder.onstop = resolve; }); recorder.start();
        let start, previous, workSince;
        await new Promise(resolve => {
          function frame(now) {
            start ??= now; previous ??= now;
            q.crew.update(Math.min(.05, (now - previous) / 1000), q.state); previous = now;
            if (q.control.working(q.jobId)) workSince ??= now;
            if (workSince && now - workSince > 2000) q.control.recall(q.jobId);
            q.renderer.render(q.scene, q.camera);
            if ((q.control.aboard(q.jobId) && workSince) || now - start > 24000) resolve(); else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
        recorder.stop(); await done; stream.getTracks().forEach(track => track.stop());
        return Array.from(new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()));
      });
      await fs.writeFile(`${output}/${kind === 'construction' ? 'construction-crew' : 'vehicle-crew'}.webm`, Buffer.from(bytes));
    }
    const boarding = await page.evaluate(() => {
      const q = window.qa;
      q.state.emergencies = [];
      q.control.recall(q.jobId);
      const held = !q.control.aboard(q.jobId);
      let frames = 0, sawBoarding = false;
      while (!q.control.aboard(q.jobId) && frames++ < 1800) {
        q.control.recall(q.jobId); // Repeated traffic polls cannot restart the animation.
        q.crew.update(1 / 60, q.state);
        if ([...q.crew.workers.values()].some(w => w.phase === 'boarding')) sawBoarding = true;
      }
      const rig = q.doors();
      const closed = [...rig.pivots.values()].every(p => Math.abs(p.rotation.y) < 1e-8);
      const aboard = q.control.aboard(q.jobId);
      q.control.release(q.jobId);
      return { held, sawBoarding, aboard, closed, remaining: q.crew.workers.size, sessions: q.crew.crews.size };
    });
    // The optional recording has already completed the fire crew's boarding sequence.
    assert.ok(boarding.aboard && boarding.closed && !boarding.remaining && !boarding.sessions, JSON.stringify(boarding));
    if (!(process.env.QA_VIDEO && kind === (process.env.QA_KIND || 'fire'))) assert.ok(boarding.held && boarding.sawBoarding);
    results.push({ kind, exiting, working, boarding });
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ results, output }, null, 2));
} finally { await browser.close(); }
