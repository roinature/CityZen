import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import * as THREE from '/node_modules/.vite/deps/three.js';
      import { CityBuildings } from '/src/world/CityBuildings.ts';
      import { CITY_STYLES } from '/src/world/CityStyle.ts';
      import { JUNIPER_COURT_SCENE } from '/src/world/JuniperCourt.ts';
      import { loadResidentialModel } from '/src/world/ResidentialModels.ts';
      import { indexRoads, SIDES } from '/src/world/RoadSurface.ts';
      import { ObstacleMap } from '/src/world/explore/ObstacleMap.ts';
      import { WalkTraveller } from '/src/world/explore/WalkTraveller.ts';
      window.qa = { THREE, CityBuildings, CITY_STYLES, JUNIPER_COURT_SCENE, loadResidentialModel,
        indexRoads, SIDES, ObstacleMap, WalkTraveller };
    `,
  }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173/');
  await page.waitForFunction(() => window.qa);
  const result = await page.evaluate(async () => {
    const { THREE, CityBuildings, CITY_STYLES, JUNIPER_COURT_SCENE, loadResidentialModel,
      indexRoads, SIDES, ObstacleMap, WalkTraveller } = window.qa;
    const models = await loadResidentialModel('juniper-court');
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1200, 900);
    const options = { style: CITY_STYLES.classic, skyline: 1, featuredApartment: true };
    const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
    const captures = {};
    const floors = [];
    const facade = [];
    const studio = { id: 'medium-lot', type: 'zone_residential', density: 'medium', developmentLevel: 1, placedAt: 0, position: { x: 5, z: 5 } };
    for (let facing = 0; facing < SIDES.length; facing++) {
      const [fx, fz] = SIDES[facing];
      const city = new CityBuildings();
      city.residentialModels.set('juniper-court', models);
      const road = { ...studio, id: 'street', type: 'road_street', position: {x: 5 + fx, z: 5 + fz} };
      const other = { ...studio, id: 'another-lot', placedAt: 1, position: { x: 12, z: 5 } };
      const lots = [other, studio, road];
      city.rebuild(lots, indexRoads(lots), options);
      city.update(1);
      const editor = city.getPascalBuilding(studio);
      const obstacles = new ObstacleMap(20, city.getFootprints());
      const entrance = obstacles.entrances.find(value => value.name === 'Juniper Court');
      if (!entrance) throw new Error('Missing Juniper Court entrance');
      const t = new WalkTraveller();
      t.x = entrance.x + fx * 0.15;
      t.z = entrance.z + fz * 0.15;
      const world = { size: 20, obstacles, surfaceAt: () => 'lot', onSidewalk: () => false,
        groundY: () => 0.035, traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} }, boats: { nearestRideable: () => null } };
      t.update(1/60, idle, world);
      facade.push({
        facing: entrance.fx === fx && entrance.fz === fz,
        cityScale: Math.abs(city.getFootprints().find(box => box.entrance === entrance).top - 1.39) < 0.08,
        name: editor?.name,
        prompt: t.prompt(),
        approach: !obstacles.hits(t.x, t.z, 0.04, 0.095),
        usesExport: city.group.children.filter(child => child.name.startsWith('pascal-building-medium-lot-')).length
          === models[facing].parts.length,
      });
      if (facing !== 1) {
        t.dispose();
        city.clear();
        continue;
      }
      const exterior = new THREE.Scene();
      exterior.background = new THREE.Color(0xc5d4dc);
      exterior.add(city.group, new THREE.HemisphereLight(0xfff5e2, 0x657366, 2));
      const sun = new THREE.DirectionalLight(0xfff9ee, 2.3);
      sun.position.set(3, 8, 6);
      exterior.add(sun);
      const camera = new THREE.PerspectiveCamera(42, 1200 / 900, 0.01, 100);
      camera.position.set(6.85, 1.75, 7.35);
      camera.lookAt(5.5, 0.62, 5.5);
      renderer.render(exterior, camera);
      captures.exterior = renderer.domElement.toDataURL('image/png');
      const outside = { x: t.x, z: t.z };
      const use = () => t.update(1/60, { ...idle, use: true }, world);
      use();

      const step = 0.02;
      function reachablePoints() {
        const start = { x: t.x, z: t.z };
        const visited = new Set(['0,0']);
        const queue = [[0, 0]];
        for (let i = 0; i < queue.length; i++) {
          const [x,z] = queue[i];
          for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const nx = x + dx, nz = z + dz;
            const key = nx + ',' + nz;
            if (visited.has(key) || t.interior.blocked(start.x + nx * step, start.z + nz * step, 0.0372)) continue;
            visited.add(key);
            queue.push([nx, nz]);
          }
        }
        return queue.map(([x, z]) => [start.x + x * step, start.z + z * step]);
      }
      function lift(direction) {
        const arrow = t.environment.getObjectByName('lift-' + direction);
        if (!arrow) throw new Error('A floor is missing an accessible lift direction');
        const ax = entrance.x + arrow.position.x, az = entrance.z + arrow.position.z - 0.1;
        const approach = reachablePoints().find(([x,z]) => Math.hypot(x-ax,z-az) < 0.035);
        if (!approach) throw new Error('The lift arrow is unreachable from the landing');
        [t.x,t.z] = approach;
        use();
      }
      for (const storey of entrance.liveBuilding.floors) {
        if (t.interior.storeyName !== storey.name) throw new Error('Walk mode opened the wrong floor');
        await t.interior.ready;
        const roomPoints = reachablePoints().map(([x,z]) => [
          (x - entrance.x + storey.centerX) * 8,
          (z - entrance.z - 0.7 + storey.frontZ) * 8,
        ]);
        const rooms = Object.values(JUNIPER_COURT_SCENE.nodes).filter(node =>
          node.type === 'zone' && node.parentId === storey.id && node.polygon?.length);
        function includesPoint(polygon, [x,z]) {
          let inside = false;
          for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [xi,zi] = polygon[i], [xj,zj] = polygon[j];
            if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
          }
          return inside;
        }
        floors.push({
          name: storey.name,
          items: storey.items.length,
          beds: storey.items.filter(item => ['double-bed', 'single-bed'].includes(item.assetId)).length,
          detailedFurniture: t.environment.children.filter(child => child.name.startsWith('pascal-item-')).length,
          blockedRooms: rooms.filter(room => !roomPoints.some(point => includesPoint(room.polygon, point))).map(room => room.name),
        });
        const inside = new THREE.Scene();
        inside.background = new THREE.Color(0xd6e0da);
        inside.add(t.environment);
        const ceiling = t.environment.getObjectByName('ceiling');
        ceiling.visible = false;
        camera.position.set(entrance.x + 2.15, -16.9, entrance.z + 2.7);
        camera.lookAt(entrance.x, -20, entrance.z - 0.14);
        renderer.render(inside, camera);
        captures['floor-' + floors.length] = renderer.domElement.toDataURL('image/png');
        ceiling.visible = true;
        inside.remove(t.environment);
        if (t.environment.getObjectByName('lift-up')) lift('up');
      }
      lift('down');
      lift('down');
      const exit = reachablePoints().find(([x,z]) => t.interior.atExit(x,z));
      if (!exit) throw new Error('The street exit is unreachable');
      [t.x,t.z] = exit;
      const exitPrompt = t.prompt();
      use();
      if (t.x !== outside.x || t.z !== outside.z || t.environment.visible)
        throw new Error(JSON.stringify({ exitPrompt, outside, now: { x: t.x, z: t.z, floor: t.interior.storeyName }, exit }));
      t.dispose();
      city.clear();
    }
    renderer.dispose();
    return { facade, floors, captures };
  });
  assert.equal(result.facade.length, 4);
  for (const entry of result.facade) {
    assert.deepEqual(entry, {
      facing: true, cityScale: true, name: 'Juniper Court', prompt: 'E: enter Juniper Court', approach: true, usesExport: true,
    });
  }
  assert.deepEqual(result.floors.map(floor => floor.items), [15, 16, 18]);
  assert.deepEqual(result.floors.map(floor => floor.beds), [1, 1, 3]);
  assert.ok(result.floors.every(floor => floor.detailedFurniture === floor.items), JSON.stringify(result.floors));
  for (const floor of result.floors) assert.deepEqual(floor.blockedRooms, [], floor.name);
  assert.deepEqual(errors, []);
  if (process.env.QA_OUTPUT) {
    await mkdir(process.env.QA_OUTPUT, { recursive: true });
    for (const [name, png] of Object.entries(result.captures)) {
      await writeFile(`${process.env.QA_OUTPUT}/juniper-court-${name}.png`, Buffer.from(png.split(',')[1], 'base64'));
    }
  }
  console.log(JSON.stringify(result.floors, null, 2));
  console.log('Juniper Court exterior, four street approaches, all furnished rooms, and round-trip lift and street access passed.');
} finally {
  await browser.close();
}
