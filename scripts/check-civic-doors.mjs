// Real keyboard/touch controls and ExploreMode handoffs. Requires the Vite server.
// Uses an isolated browser context and a temporary city; existing saves stay untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-civic-doors';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
  // Ignore development hot reloads while the workspace is being edited.
  await page.routeWebSocket('**', socket => socket.close());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      const doors = await import('/src/world/VehicleDoors.ts');
      const { createCivic, loadCivic } = await import('/src/world/Civic.ts');
      const { disposeCarMesh, createContactShadow } = await import('/src/world/CarManager.ts');
      window.__doorsQA = { carManager, exploreMode, doors, seed: async () => {
        const { CityRoom, createEmptyGrid, BuildingType: BT, setGridBuilding } = await import('/@fs${root}/shared/src/index.ts');
        const city = new CityRoom('doors-qa', 'Civic doors QA', 'qa', 'QA').state;
        city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 0;
        for (let x = 0; x < 64; x++) {
          const road = { id: 'r' + x, type: BT.ROAD_STREET, position: { x, z: 20 }, placedBy: 'qa', placedAt: 0 };
          city.buildings.push(road); setGridBuilding(city.grid, road);
        }
        normalizeGridSlots(city.grid, city.buildings); setSite(undefined, city.grid); cityState = city;
        cityRenderer.syncState(city); buildMode.setCityState(city);
        lobby.hide(); worldMap.hide(); cityLoading.hide(); setInCity(true);
        await loadCivic();
        carManager.clear(); carManager.syncNetwork(city, 0);
        let car;
        for (let i = 0; i < 100 && !car; i++) car = carManager.spawnCar(carManager.network);
        if (!car) throw new Error('No test route');
        disposeCarMesh(car.mesh); car.mesh.removeFromParent(); car.mesh = createCivic(0xc54836, createContactShadow);
        Object.assign(car, { x: 30.5, z: 20.5, yaw: 0, v: 0, age: 2, manual: 'parked' });
        car.mesh.position.set(car.x, .03, car.z); car.mesh.rotation.y = 0;
        sceneManager.scene.add(car.mesh); carManager.cars.push(car);
        const q = window.__doorsQA; q.car = car; q.city = city; q.mesh = car.mesh;
        if (!exploreMode.start('walk', city, { x: car.x, z: car.z + .18 })) throw new Error('Could not start walking');
        q.stand = side => { const t = exploreMode.traveller; t.x = car.x; t.z = car.z + side * .18; };
        q.stand(1);
      } };
    ` });
  });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.__doorsQA);
  await page.evaluate(() => window.__doorsQA.seed());
  await page.waitForFunction(() => window.__doorsQA.exploreMode.hintEl.textContent.includes('F: open door'));
  // Keyboard opens the left door only; holding F doesn't toggle repeatedly.
  await page.keyboard.down('f');
  await page.waitForFunction(() => window.__doorsQA.car.mesh.getObjectByName('door-left').rotation.y > 1);
  await page.keyboard.up('f');
  assert.equal(await page.evaluate(() => window.__doorsQA.car.mesh.getObjectByName('door-right').rotation.y), 0);
  assert.equal(await page.evaluate(() => window.__doorsQA.car.mesh.parent !== null), true, 'open parked car is drawn outside static batches');
  await page.keyboard.press('f');
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  // Touch operates the approached side independently.
  await page.evaluate(() => window.__doorsQA.stand(-1));
  await page.getByRole('button', { name: 'Car door', exact: true }).tap();
  await page.waitForFunction(() => window.__doorsQA.car.mesh.getObjectByName('door-right').rotation.y < -1);
  await page.screenshot({ path: output + '/right-door-open.png' });
  await page.getByRole('button', { name: 'Car door', exact: true }).tap();
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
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
  await page.waitForFunction(() => !window.__doorsQA.doors.vehicleDoorsInUse(window.__doorsQA.mesh));
  const seated = await page.evaluate(() => {
    const q = window.__doorsQA, t = q.exploreMode.traveller, a = t.driver.avatar;
    const at = name => a.group.worldToLocal(a.group.getObjectByName(name).getWorldPosition(a.group.position.clone()));
    const hip = at('Bip01_L_Thigh'), knee = at('Bip01_L_Calf'), foot = at('Bip01_L_Foot');
    return { seated: t.entryFrame.seated === 1, kneeForward: knee.x > hip.x + .025,
      bentLegs: foot.y < knee.y - .01, sameSkin: a.figure.getObjectByProperty('isSkinnedMesh', true) === q.skin };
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
  console.log(JSON.stringify({ keyboard: true, touch: true, automaticEntry: true, automaticExit: true, reentry: true, hudExit: true, pausedCity: true, seatedAnimation: true, sameSkeleton: true, stationaryDuringEntry: true, errors }, null, 2));
} finally { await browser.close(); }
