// Real keyboard/touch controls and ExploreMode handoffs. Requires the Vite server.
// Uses an isolated browser context and a temporary city; existing saves stay untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const model = process.env.QA_MODEL || 'civic';
const factories = { civic: 'Civic', cheetah: 'Cheetah', mini: 'MiniCountryman', fiesta: 'Fiesta', kansai: 'KansaiSpirit', pickup: 'PickupTruck' };
if (!Object.hasOwn(factories, model)) throw new Error('QA_MODEL must be civic, cheetah, mini, fiesta, kansai or pickup');
const factory = factories[model];
const hasRearDoors = ['mini', 'pickup'].includes(model);
const parkedRoll = { pickup: .05, cheetah: .2, mini: .4, civic: .55, fiesta: .72, kansai: .9 }[model];
const output = process.env.QA_OUTPUT || `/tmp/cityzen-${model}-doors`;
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
  // Ignore development hot reloads while the workspace is being edited.
  await page.routeWebSocket('**', socket => socket.close());
  await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      // Reuse the exact modules loaded by the app, including Vite's HMR query.
      // Loading a second unversioned copy would create a separate model cache/door WeakMap.
      const loadedModule = path => performance.getEntriesByType('resource').map(entry => entry.name)
        .filter(url => new URL(url).pathname === path).at(-1) || path;
      const doors = await import(loadedModule('/src/world/VehicleDoors.ts'));
      const { create${factory}: createCar, load${factory}: loadCar } = await import(loadedModule('/src/world/${factory}.ts'));
      const { vehicleCabin } = await import(loadedModule('/src/world/VehicleCabins.ts'));
      const { disposeCarMesh, createContactShadow } = await import(loadedModule('/src/world/CarManager.ts'));
      window.__doorsQA = { THREE, carManager, exploreMode, doors, seed: async () => {
        const { CityRoom, createEmptyGrid, BuildingType: BT, setGridBuilding } = await import('/@fs${root}/shared/src/index.ts');
        const city = new CityRoom('doors-qa', 'Civic doors QA', 'qa', 'QA').state;
        city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 0;
        for (let x = 4; x < 60; x++) {
          const road = { id: 'r' + x, type: BT.ROAD_STREET, position: { x, z: 20 }, placedBy: 'qa', placedAt: 0 };
          city.buildings.push(road); setGridBuilding(city.grid, road);
        }
        normalizeGridSlots(city.grid, city.buildings); setSite(undefined, city.grid); cityState = city;
        cityRenderer.syncState(city); buildMode.setCityState(city);
        lobby.hide(); worldMap.hide(); cityLoading.hide(); setInCity(true);
        await loadCar();
        carManager.clear(); carManager.syncNetwork(city, 0);
        // Use an actual parked-fleet vehicle; this check does not need a random commuter route.
        const car = carManager.createParkedCar({ x: 30.5, z: 20.5, yaw: 0,
          roll: ${parkedRoll}, key: 'doors-qa-bay', lotId: 'doors-qa-lot' });
        if (!car) throw new Error('The loaded model could not create a parked vehicle');
        disposeCarMesh(car.mesh); car.mesh.removeFromParent(); car.mesh = createCar(0xc54836, createContactShadow);
        Object.assign(car, { x: 30.5, z: 20.5, yaw: 0, v: 0, age: 2, manual: 'parked' });
        car.mesh.position.set(car.x, .03, car.z); car.mesh.rotation.y = 0;
        sceneManager.scene.add(car.mesh); carManager.cars.push(car);
        const q = window.__doorsQA; q.car = car; q.city = city; q.mesh = car.mesh;
        if (!exploreMode.start('walk', city, { x: car.x, z: car.z + .18 })) throw new Error('Could not start walking');
        q.frontX = (vehicleCabin(car.mesh)?.frontCenter ?? 0) * car.mesh.scale.x;
        q.rearX = (vehicleCabin(car.mesh)?.rear?.center ?? 0) * car.mesh.scale.x;
        q.stand = side => { const t = exploreMode.traveller; t.x = car.x + q.frontX; t.z = car.z + side * .18; };
        q.doorAngle = side => Math.abs(car.mesh.getObjectByName(side === 1 ? 'door-left' : 'door-right').rotation.${model === 'cheetah' ? 'z' : 'y'});
        q.stand(1);
      } };
    ` });
  });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.__doorsQA);
  await page.evaluate(() => window.__doorsQA.seed());
  await page.waitForFunction(() => window.__doorsQA.exploreMode.hintEl.textContent.includes('F: open door'));
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.avatar.figure);
  const waitForDoorAction = () => page.waitForFunction(() => !window.__doorsQA.exploreMode.traveller.boarding);
  await page.evaluate(() => {
    const q = window.__doorsQA;
    q.handSamples = [];
    const sample = () => {
      const t = q.exploreMode.traveller, action = t.boarding;
      if (action?.phase === 'swing' && action.hand && t.avatar.figure) {
        const palm = t.avatar.group.getObjectByName(`Bip01_${action.hand}_Hand`);
        const grip = q.doors.vehicleDoorHandle(action.target.mesh, action.side, action.row);
        q.handSamples.push(palm.getWorldPosition(new q.THREE.Vector3()).distanceTo(grip));
      }
      requestAnimationFrame(sample);
    };
    sample();
    q.walkStart = [q.exploreMode.traveller.x, q.exploreMode.traveller.z];
  });
  // Keyboard opens the left door only; holding F doesn't toggle repeatedly.
  await page.keyboard.down('f');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.boarding?.phase === 'reach');
  assert.equal(await page.evaluate(() => window.__doorsQA.doorAngle(1)), 0, 'door stays shut until the player reaches the handle');
  assert.ok(await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller;
    return Math.hypot(t.x - q.walkStart[0], t.z - q.walkStart[1]) > .03;
  }), 'the player actually walks to the door');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.boarding?.phase === 'swing' && window.__doorsQA.doors.vehicleDoorOpenness(window.__doorsQA.mesh, 1) > .4);
  await page.screenshot({ path: output + '/holding-door.png' });
  await page.waitForFunction(() => window.__doorsQA.doorAngle(1) > 1);
  await page.keyboard.up('f');
  await waitForDoorAction();
  const handContact = await page.evaluate(() => {
    const samples = window.__doorsQA.handSamples;
    return { samples: samples.length, maxError: Math.max(...samples) };
  });
  assert.ok(handContact.samples > 10 && handContact.maxError < .015, JSON.stringify(handContact));
  assert.equal(await page.evaluate(() => window.__doorsQA.car.mesh.getObjectByName('door-right').rotation.y), 0);
  assert.equal(await page.evaluate(() => window.__doorsQA.car.mesh.parent !== null), true, 'open parked car is drawn outside static batches');
  await page.keyboard.press('f');
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  await waitForDoorAction();
  // Touch operates the approached side independently.
  await page.evaluate(() => window.__doorsQA.stand(-1));
  await page.getByRole('button', { name: 'Car door', exact: true }).tap();
  await page.waitForFunction(() => window.__doorsQA.doorAngle(-1) > 1);
  await waitForDoorAction();
  await page.screenshot({ path: output + '/right-door-open.png' });
  await page.getByRole('button', { name: 'Car door', exact: true }).tap();
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  await waitForDoorAction();
  if (hasRearDoors) {
    // Rear doors have their own handles and never toggle the front doors.
    for (const side of [1, -1]) {
      await page.evaluate(side => {
        const q = window.__doorsQA;
        q.stand(side); q.exploreMode.traveller.x = q.car.x + q.rearX;
      }, side);
      await page.keyboard.press('f');
      await page.waitForFunction(side => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, side, 'rear'), side);
      await waitForDoorAction();
      assert.equal(await page.evaluate(side => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, side), side), false);
      await page.keyboard.press('f');
      await page.waitForFunction(side => !window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, side, 'rear'), side);
      await waitForDoorAction();
    }
    await page.keyboard.press('f'); // An open rear door must not leave the driver stuck.
    await page.waitForFunction(() => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, -1, 'rear'));
    await waitForDoorAction();
    await page.evaluate(() => window.__doorsQA.stand(-1));
  }
  // Retain the very same loaded skin and skeleton across the walking/driving handoffs.
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.avatar.figure);
  await page.evaluate(() => {
    const q = window.__doorsQA;
    q.character = q.exploreMode.traveller.character;
    q.skin = q.character.avatar.figure.getObjectByProperty('isSkinnedMesh', true);
    q.skeleton = q.skin.skeleton;
  });
  // E first opens the approached door, then transfers the same car to the driver.
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, -1));
  assert.equal(await page.evaluate(() => window.__doorsQA.exploreMode.traveller.kind), 'walk');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.kind === 'drive');
  const entering = await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller;
    q.entryPosition = [t.x, t.z];
    return { sameCharacter: t.driver === q.character, entering: !!t.entering,
      sameSkeleton: t.driver.avatar.figure.getObjectByProperty('isSkinnedMesh', true).skeleton === q.skeleton };
  });
  assert.ok(entering.sameCharacter && entering.entering && entering.sameSkeleton, JSON.stringify(entering));
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.entryFrame.seated > .4);
  const midEntry = await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller;
    return { stopped: t.v === 0 && t.x === q.entryPosition[0] && t.z === q.entryPosition[1],
      duck: t.entryFrame.duck, doorOpen: q.doors.vehicleDoorIsOpen(q.mesh, t.driverSide) };
  });
  await page.keyboard.up('w');
  assert.ok(midEntry.stopped && midEntry.duck > .3 && midEntry.doorOpen, JSON.stringify(midEntry));
  await page.waitForFunction(() => {
    const f = window.__doorsQA.exploreMode.traveller.entryFrame;
    return f.seated > .99 && f.legs < .05;
  });
  const hipsFirst = await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller, root = t.driverRoot;
    const at = name => root.worldToLocal(t.driver.avatar.group.getObjectByName(name).getWorldPosition(new q.THREE.Vector3()));
    const hip = at('Bip01_L_Thigh'), foot = at('Bip01_L_Foot');
    return { facesStreet: Math.abs(t.entryFrame.yaw) > 1.4, feetOutside: t.driverSide * (foot.z - hip.z) > .025 };
  });
  assert.ok(hipsFirst.facesStreet && hipsFirst.feetOutside, JSON.stringify(hipsFirst));
  await page.screenshot({ path: output + '/hips-first-entry.png' });
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  const seated = await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller, a = t.driver.avatar;
    const at = name => a.group.worldToLocal(a.group.getObjectByName(name).getWorldPosition(a.group.position.clone()));
    const hip = at('Bip01_L_Thigh'), knee = at('Bip01_L_Calf'), foot = at('Bip01_L_Foot');
    let visibleThroughWindow = true;
    if (q.mesh.userData.vehicleModel === 'pickup') {
      const head = a.group.getObjectByName('Bip01_Head').getWorldPosition(new q.THREE.Vector3());
      const outward = new q.THREE.Vector3(0, 0, t.driverSide).applyQuaternion(q.mesh.getWorldQuaternion(new q.THREE.Quaternion()));
      const ray = new q.THREE.Raycaster(head.clone().addScaledVector(outward, .3), outward.negate(), 0, .298);
      const hits = ray.intersectObject(q.mesh, true);
      visibleThroughWindow = hits.length > 0 && hits.every(hit => hit.object.material.transparent && hit.object.material.opacity < .5);
    }
    return { seated: t.entryFrame.seated === 1, kneeForward: knee.x > hip.x + .025,
      bentLegs: foot.y < knee.y - .01, visibleThroughWindow,
      clearsRoof: new q.THREE.Box3().setFromObject(a.group, true).max.y <= q.doors.closedVehicleBounds(q.mesh).max.y + .004, sameSkin: a.figure.getObjectByProperty('isSkinnedMesh', true) === q.skin };
  });
  assert.ok(Object.values(seated).every(Boolean), JSON.stringify(seated));

  assert.equal(await page.evaluate(() => window.__doorsQA.exploreMode.traveller.target.mesh === window.__doorsQA.mesh), true);
  await page.keyboard.down('w');
  await page.waitForFunction(() => Math.abs(window.__doorsQA.exploreMode.traveller.v) > .05);
  await page.keyboard.up('w');
  // Exit reverses the character motion through the occupied side before parking.
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, -1));
  assert.equal(await page.evaluate(() => window.__doorsQA.exploreMode.traveller.kind), 'drive');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.kind === 'walk');
  assert.equal(await page.evaluate(() => window.__doorsQA.car.manual), 'parked');
  assert.equal(await page.evaluate(() => window.__doorsQA.exploreMode.traveller.character === window.__doorsQA.character), true, 'same character returns to walking');
  assert.equal(await page.evaluate(() => window.__doorsQA.character.avatar.seated), null, 'walking clears the seated pose');
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  // Re-entry and the HUD Exit button use the same animation path.
  await page.evaluate(() => window.__doorsQA.stand(1));
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.kind === 'drive');
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  await page.getByRole('button', { name: 'Exit car', exact: true }).click();
  await page.waitForFunction(() => window.__doorsQA.doors.vehicleDoorIsOpen(window.__doorsQA.mesh, 1));
  await page.waitForFunction(() => window.__doorsQA.exploreMode.traveller.kind === 'walk');
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  assert.equal(await page.evaluate(() => window.__doorsQA.car.mesh === window.__doorsQA.mesh), true);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ model, rearDoors: hasRearDoors, keyboard: true, touch: true, walkingToHandle: true, handContact, hipsFirst, automaticEntry: true, automaticExit: true, reentry: true, hudExit: true, pausedCity: true, seatedAnimation: true, sameSkeleton: true, stationaryDuringEntry: true, errors }, null, 2));
} finally { await browser.close(); }
