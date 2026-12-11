import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', r => r.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { WalkTraveller } from '/src/world/explore/WalkTraveller.ts';
    import { ObstacleMap } from '/src/world/explore/ObstacleMap.ts';
    import { BuildingInterior } from '/src/world/explore/BuildingInterior.ts';
    import { makeInteriorPlan } from '/src/world/explore/InteriorPlans.ts';
    window.qa = { THREE, WalkTraveller, ObstacleMap, BuildingInterior, makeInteriorPlan };
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const plans = await page.evaluate(async () => {
    const { BuildingInterior, makeInteriorPlan, THREE } = window.qa;
    const results = [];
    const seen = new Set();
    for (const label of ['house', 'apartment', 'apartment complex']) for (let i = 0; i < 12; i++) {
      const key = `interior-qa-${i}`;
      const plan = makeInteriorPlan(key, label);
      if (seen.has(plan.id)) continue;
      seen.add(plan.id);
      const room = new BuildingInterior();
      const entrance = { key, label, x: 8, z: 11, fx: 0, fz: 1 };
      room.enter(entrance);
      await room.ready;
      const fallback = room.group.children.some(c => c.name.startsWith('fallback-'));
      const loaded = room.group.children.filter(c => c.name.startsWith('kenney-')).length;
      const blocked = (x, z) => room.blocked(8 + x, 11 + z, 0.0372);
      // Flood-fill the real collision map with the walker's radius, starting at
      // the real entry position. Every room doorway must be reachable.
      const queue = [[0, 0.38]], visited = new Set(['0,0']);
      for (let head = 0; head < queue.length; head++) {
        const [x, z] = queue[head];
        for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = Math.round((x + dx * 0.02) * 100) / 100;
          const nz = Math.round((z + dz * 0.02) * 100) / 100;
          const id = `${nx},${nz}`;
          if (visited.has(id) || blocked(nx, nz)) continue;
          visited.add(id); queue.push([nx, nz]);
        }
      }
      const targets = [[-0.32, -0.53], [0.35, -0.53], [-plan.halfWidth + 0.3, 0.4]];
      if (plan.id === 'two-bedroom-house') targets.push([-0.32, -1.4]);
      const reachable = targets.every(([x,z]) => queue.some(([qx,qz]) => Math.hypot(qx-x,qz-z) < 0.06));
      const solidProps = plan.props.filter(p => p.solid !== false);
      const collisions = solidProps.every(p => blocked(p.x, p.z));
      room.leave(); room.enter(entrance); await room.ready;
      const stable = room.group.userData.plan === plan.id;
      // Render each plan from above with its ceiling hidden to inspect furniture.
      room.group.getObjectByName('ceiling').visible = false;
      const scene = new THREE.Scene(); scene.background = new THREE.Color(0xdce4dd); scene.add(room.group);
      const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setSize(800, 800);
      const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100);
      camera.position.set(8 + 1.9, -17.2, 11 + 2.1);
      camera.lookAt(8, -20, 11 + (plan.back + 0.7) / 2);
      renderer.render(scene, camera);
      window.qa.planPreviews ??= {};
      window.qa.planPreviews[plan.id] = renderer.domElement.toDataURL('image/png');
      renderer.dispose();
      room.dispose();
      results.push({ id: plan.id, pascal: !!plan.pascal, fallback, loaded, expected: plan.props.length, reachable, collisions, stable });
    }
    // A superseded asynchronous load cannot add stale furniture to the next home.
    const room = new BuildingInterior();
    room.enter({ key: 'old', label: 'house', x: 0, z: 0, fx: 0, fz: 1 });
    const previous = room.ready;
    room.enter({ key: 'new', label: 'apartment', x: 0, z: 0, fx: 0, fz: 1 });
    await Promise.all([previous, room.ready]);
    if (room.group.children.filter(c => c.name.startsWith('kenney-')).length !== makeInteriorPlan('new', 'apartment').props.length)
      throw new Error('Superseded interior leaked furniture');
    room.dispose();
    return results;
  });
  assert.equal(plans.length, 4);
  for (const plan of plans) {
    assert.equal(plan.pascal, true, JSON.stringify(plan));
    assert.equal(plan.fallback, false, JSON.stringify(plan));
    assert.equal(plan.loaded, plan.expected, JSON.stringify(plan));
    assert.ok(plan.reachable && plan.collisions && plan.stable, JSON.stringify(plan));
  }
  const { writeFile } = await import('node:fs/promises');
  for (const [id, png] of Object.entries(await page.evaluate(() => window.qa.planPreviews)))
    await writeFile(`/tmp/cityzen-interior-${id}.png`, Buffer.from(png.split(',')[1], 'base64'));
  console.log(JSON.stringify({ plans }, null, 2));
  const results = await page.evaluate(async () => {
    const { THREE, WalkTraveller, ObstacleMap } = window.qa;
    const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
    const results = [];
    for (const [fx, fz] of [[1,0],[0,1],[-1,0],[0,-1]]) {
      const entrance = { key: 'home', x: 10 + fx * 0.4, z: 10 + fz * 0.4, fx, fz, label: 'house' };
      const obstacles = new ObstacleMap(30, [{ x0: 9.6, z0: 9.6, x1: 10.4, z1: 10.4, top: 0.4, entrance }]);
      const frontOnly = !obstacles.entranceNear(entrance.x - fx * 0.1, entrance.z - fz * 0.1)
        && !obstacles.entranceNear(entrance.x + fx, entrance.z + fz);
      const world = { size: 30, obstacles, surfaceAt: () => 'lot', onSidewalk: () => false, groundY: () => 0.035,
        traffic: { nearestRideable: () => ({ x: 10, z: 10 }), getCars: () => [], setPlayer() {} }, boats: { nearestRideable: () => null } };
      const t = new WalkTraveller();
      t.x = entrance.x + fx * 0.14; t.z = entrance.z + fz * 0.14; t.yaw = 0.8;
      const outside = { x: t.x, z: t.z };
      t.update(1/60, idle, world);
      const prompt = t.prompt();
      t.update(1/60, { ...idle, use: true }, world);
      const entered = !!t.outside && t.environment.visible && !t.handoff;
      const shot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
      t.shot(0, shot);
      // Indoors stays over the shoulder: behind the walker, inside the room, under the ceiling, body shown.
      const back = Math.hypot(shot.position.x - t.x, shot.position.z - t.z);
      const local = { x: shot.position.x - entrance.x, z: shot.position.z - entrance.z };
      const indoorCamera = shot.position.y < -19 && shot.rigid && t.figure.visible && back > 0.12
        && shot.position.y < t.interior.ceiling && t.interior.inView(shot.position.x, shot.position.z, 0.02)
        && local.z <= 0.7;
      t.shot(1, shot);
      const indoorEyes = !t.figure.visible && Math.hypot(shot.position.x - t.x, shot.position.z - t.z) < 0.05;
      // Walk through the open central aisle into the room, then against the back wall.
      for (let i = 0; i < 240; i++) t.update(1/60, { ...idle, forward: true }, world);
      const contained = t.z >= entrance.z + t.interior.plan.back && t.z < entrance.z + t.interior.plan.back + 0.15;
      const furniture = t.interior.blocked(entrance.x - t.interior.plan.halfWidth + 0.2, entrance.z + 0.05, 0.04);
      t.update(1/60, { ...idle, use: true }, world);
      const noRemoteExit = !!t.outside;
      t.x = entrance.x; t.z = entrance.z + 0.45;
      t.update(1/60, { ...idle, use: true }, world);
      const returned = !t.outside && !t.environment.visible && t.x === outside.x && t.z === outside.z && t.figure.visible;
      t.shot(0, shot);
      const cameraCut = shot.rigid && shot.position.y > 0;
      // Demolition automatically returns the player to the street.
      world.traffic.nearestRideable = () => null;
      t.update(1/60, { ...idle, use: true }, world);
      world.obstacles = new ObstacleMap(30, []);
      t.update(1/60, idle, world);
      const demolitionExit = !t.outside;
      t.environment.removeFromParent();
      t.dispose();
      results.push({ fx, fz, prompt, frontOnly, entered, indoorCamera, indoorEyes, contained, furniture, noRemoteExit, returned, cameraCut, demolitionExit });
    }
    // Render a representative furnished interior from its real first-person camera.
    const t = new WalkTraveller();
    const e = { key: 'preview', x: 0, z: 0, fx: 0, fz: 1, label: 'house' };
    t.interior.enter(e);
    await t.interior.ready;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x202a27); scene.add(t.environment);
    const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setSize(1100, 800);
    renderer.domElement.style.cssText = 'position:fixed;inset:0;z-index:99999'; document.body.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(65, 1100/800, 0.01, 100);
    camera.position.set(0, -20 + 0.15, 0.4); camera.lookAt(-0.1, -20 + 0.14, -0.6);
    renderer.render(scene, camera);
    window.qa.preview = { t, renderer };
    return results;
  });
  for (const result of results) {
    assert.equal(result.prompt, 'E: enter this house');
    for (const [key, value] of Object.entries(result)) if (typeof value === 'boolean') assert.ok(value, `${key} failed facing ${result.fx},${result.fz}`);
  }
  await page.screenshot({ path: '/tmp/cityzen-building-interior.png' });
  const importedResults = await page.evaluate(async () => {
    const { THREE, WalkTraveller, ObstacleMap } = window.qa;
    const { CityBuildings } = await import('/src/world/CityBuildings.ts');
    const { CityRenderer } = await import('/src/world/CityRenderer.ts');
    const { ExploreWorld } = await import('/src/world/explore/ExploreWorld.ts');
    const { loadResidentialModel, PASCAL_COTTAGE_MODEL, RESIDENTIAL_MODELS, RESIDENTIAL_MODEL_FOOTPRINTS } = await import('/src/world/ResidentialModels.ts');
    const { CITY_STYLES } = await import('/src/world/CityStyle.ts');
    const { SIDES, indexRoads } = await import('/src/world/RoadSurface.ts');
    const source = await (await fetch('/src/world/CityBuildings.ts')).text();
    const sharedPath = source.match(/from "([^"\n]*shared\/src\/index.ts[^"\n]*)"/)[1];
    const { BuildingType, ZoneDensity } = await import(sharedPath);
    const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
    const results = [];
    for (const id of RESIDENTIAL_MODELS) {
      const models = await loadResidentialModel(id);
      for (let facing = 0; facing < 4; facing++) {
        const city = new CityBuildings(); city.residentialModels.set(id, models);
        const { w, d } = RESIDENTIAL_MODEL_FOOTPRINTS[id];
        const options = { style: CITY_STYLES.classic, skyline: 1 };
        let placed;
        for (let attempt = 0; attempt < 100; attempt++) {
          const x = attempt * 3, z = 5;
          const lot = { type: BuildingType.ZONE_RESIDENTIAL, placedBy: 'qa', placedAt: 0, developmentLevel: 3, density: ZoneDensity.MEDIUM };
          placed = Array.from({ length: w * d }, (_, i) => ({ ...lot, id: 'lot-' + i, position: { x: x + Math.floor(i / d), z: z + i % d } }));
          const position = [{ x: x+w, z }, { x, z: z+d }, { x: x-1, z }, { x, z: z-1 }][facing];
          placed.push({ ...lot, id: 'road', type: BuildingType.ROAD_STREET, position });
          if (city.layOut(placed, indexRoads(placed), options)[0].importedResidential === id) break;
        }
        // Start with procedural fallbacks, then load the complex without changing city state.
        city.residentialModels.clear();
        city.rebuild(placed, indexRoads(placed), options);
        const host = Object.create(CityRenderer.prototype);
        Object.assign(host, { buildings: city, models: new Map(), obstacles: null, needsSync: false });
        const state = { buildings: placed, grid: Array.from({ length: 400 }, () => []) };
        const exploreWorld = new ExploreWorld(null, null, null, () => host.getObstacles());
        exploreWorld.sync(state);
        const fallbackMap = exploreWorld.obstacles;
        const cacheStable = host.getObstacles() === fallbackMap;
        city.residentialModels.set(id, models);
        city.rebuild(placed, indexRoads(placed), options); city.update(1);
        exploreWorld.sync(state);
        const refreshedAfterLoad = exploreWorld.obstacles !== fallbackMap
          && exploreWorld.obstacles.entrances[0].label === 'apartment complex';
        const entrance = city.getFootprints()[0].entrance;
        const [fx, fz] = SIDES[facing];
        const t = new WalkTraveller();
        t.x = entrance.x + fx * 0.2; t.z = entrance.z + fz * 0.2;
        const outside = { x: t.x, z: t.z };
        const world = { size: 400, obstacles: new ObstacleMap(400, city.getFootprints()), surfaceAt: () => 'lot',
          groundY: () => 0.035, onSidewalk: () => false,
          traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} }, boats: { nearestRideable: () => null } };
        t.update(1/60, idle, world);
        const prompt = t.prompt();
        const reachable = !world.obstacles.hits(t.x, t.z, 0.04, 0.095);
        t.update(1/60, { ...idle, use: true }, world);
        const entered = !!t.outside && t.environment.visible;
        t.x = entrance.x; t.z = entrance.z + 0.45;
        t.update(1/60, { ...idle, use: true }, world);
        const returned = !t.outside && t.x === outside.x && t.z === outside.z;
        results.push({ id, facing, prompt, reachable, entered, returned, cacheStable, refreshedAfterLoad });
        if (facing === 1) {
          const scene = new THREE.Scene(); scene.background = new THREE.Color(0xb8c9d0);
          scene.add(city.group, new THREE.HemisphereLight(0xffffff, 0x697363, 2));
          const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(3, 8, 5); scene.add(sun);
          const renderer = window.qa.preview.renderer;
          const camera = new THREE.PerspectiveCamera(65, 1100/800, 0.01, 100);
          camera.position.set(entrance.x + 0.2, 0.22, entrance.z + 0.65);
          camera.lookAt(entrance.x, 0.18, entrance.z);
          renderer.render(scene, camera);
          window.qa.importedEntryPreview = renderer.domElement.toDataURL('image/png');
          // Keep the final complex rendered for a visual check.
        }
        t.dispose(); city.clear();
      }
    }
    const cottageModels = await loadResidentialModel(PASCAL_COTTAGE_MODEL);
    for (let facing = 0; facing < 4; facing++) {
      const city = new CityBuildings();
      city.residentialModels.set(PASCAL_COTTAGE_MODEL, cottageModels);
      const options = { style: CITY_STYLES.classic, skyline: 1 };
      let placed;
      const [fx, fz] = SIDES[facing];
      for (let x = 3; x < 100; x++) {
        const lot = { id: 'cottage-' + x, type: BuildingType.ZONE_RESIDENTIAL, placedBy: 'qa', placedAt: 0,
          developmentLevel: 1, density: ZoneDensity.LOW, position: { x, z: 5 } };
        placed = [lot, { ...lot, id: 'road', type: BuildingType.ROAD_STREET, position: { x: x + fx, z: 5 + fz } }];
        if (city.layOut(placed, indexRoads(placed), options)[0].importedResidential === PASCAL_COTTAGE_MODEL) break;
      }
      city.rebuild(placed, indexRoads(placed), options);
      city.update(1);
      const rendered = city.group.children.some(child => child.name.startsWith(`pascal-cottage-${facing}-`));
      const obstacles = new ObstacleMap(101, city.getFootprints());
      const [entrance] = obstacles.entrances;
      const t = new WalkTraveller();
      t.x = entrance.x + fx * 0.15;
      t.z = entrance.z + fz * 0.15;
      const reachable = !obstacles.hits(t.x, t.z, 0.04, 0.095);
      const world = { size: 101, obstacles, surfaceAt: () => 'lot', groundY: () => 0.035, onSidewalk: () => false,
        traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} }, boats: { nearestRideable: () => null } };
      t.update(1/60, idle, world);
      const prompt = t.prompt();
      t.update(1/60, { ...idle, use: true }, world);
      const entered = !!t.outside && t.environment.visible && t.environment.userData.plan === 'cottage';
      if (!rendered || !reachable || prompt !== 'E: enter this house' || !entered || entrance.fx !== fx || entrance.fz !== fz)
        throw new Error(`Cottage exterior or entrance failed facing ${facing}`);
      if (facing === 1) {
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xc5d4dc);
        scene.add(city.group, new THREE.HemisphereLight(0xfff5df, 0x697363, 2));
        const sun = new THREE.DirectionalLight(0xffffff, 2);
        sun.position.set(3, 8, 5);
        scene.add(sun);
        const camera = new THREE.PerspectiveCamera(54, 1100/800, 0.01, 100);
        camera.position.set(entrance.x + 0.6, 0.6, entrance.z + 0.95);
        camera.lookAt(entrance.x, 0.18, entrance.z - 0.24);
        const renderer = window.qa.preview.renderer;
        renderer.render(scene, camera);
        window.qa.pascalCottagePreview = renderer.domElement.toDataURL('image/png');
      }
      t.dispose();
      city.clear();
    }
    return results;
  });
  const cottagePreview = await page.evaluate(() => window.qa.pascalCottagePreview);
  await writeFile('/tmp/cityzen-pascal-cottage.png', Buffer.from(cottagePreview.split(',')[1], 'base64'));
  console.log('Pascal cottage fits and opens in all four street orientations.');
  for (const result of importedResults) {
    assert.equal(result.prompt, 'E: enter this apartment complex');
    assert.ok(result.reachable && result.entered && result.returned && result.cacheStable && result.refreshedAfterLoad, JSON.stringify(result));
  }
  console.log(JSON.stringify({ importedComplexes: importedResults }, null, 2));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: '/tmp/cityzen-imported-complex-entry.png' });
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
