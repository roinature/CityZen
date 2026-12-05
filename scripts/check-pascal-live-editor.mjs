import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const pascalUrl = process.env.PASCAL_URL || 'http://pascal.localhost:61560';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  let projectApi;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { PascalBuildingEditor } from '/src/ui/PascalBuildingEditor.ts';
    import { browserPascalConnection } from '/src/desktop/pascalConnection.ts';
    import { CityBuildings } from '/src/world/CityBuildings.ts';
    import { BuildingInterior } from '/src/world/explore/BuildingInterior.ts';
    import { WalkTraveller } from '/src/world/explore/WalkTraveller.ts';
    import { ObstacleMap } from '/src/world/explore/ObstacleMap.ts';
    import { getStackedPascalTemplate } from '/src/world/explore/InteriorPlans.ts';
    import { readPascalBuilding } from '/src/world/explore/PascalInterior.ts';
    import { CITY_STYLES } from '/src/world/CityStyle.ts';
    import { indexRoads } from '/src/world/RoadSurface.ts';
    const city = new CityBuildings();
    const house = { id: 'test-house', type: 'zone_residential', density: 'low', developmentLevel: 1, position: {x:5,z:5}, placedAt:0, placedBy:'qa' };
    const other = { ...house, id: 'other-house', position: {x:7,z:5} };
    const apartments = { ...house, id: 'apartments', density: 'medium', position: {x:10,z:5} };
    const annex = { ...apartments, id: 'annex', position: {x:11,z:5} };
    const office = { ...apartments, id: 'office', type: 'zone_commercial', density: 'high', position: {x:15,z:5} };
    const road = { ...house, id: 'road', type: 'road_street', position: {x:12,z:5} };
    const buildings = [house, other, apartments, annex, office, road];
    const roads = indexRoads(buildings);
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#59796d'); scene.add(city.group, new THREE.HemisphereLight(0xffffff,0x697363,2));
    const renderer = new THREE.WebGLRenderer({antialias:true});
    const camera = new THREE.PerspectiveCamera(52, 1440/1000, 0.01, 100);
    camera.position.set(5.9,1.3,7.15); camera.lookAt(5.9,0,5.6);
    renderer.setSize(1440,1000); document.body.append(renderer.domElement);
    const draw = () => { city.rebuild(buildings, roads, {style:CITY_STYLES.classic,skyline:1}); city.update(1); renderer.render(scene,camera); };
    draw();
    const applied = [];
    const editor = new PascalBuildingEditor(document.body, (id,plan) => {
      city.setPascalDesign(id,plan); draw(); applied.push({id,plan});
    }, () => city.clearPascalDesigns(), async () => browserPascalConnection(${JSON.stringify(pascalUrl)}));
    const key = 'live-qa';
    editor.setCity(key);
    const button = document.createElement('button'); button.textContent = 'Edit Design'; button.style.position = 'fixed';
    button.style.zIndex = '3'; button.style.left = '20px'; button.style.top = '20px';
    button.onclick = () => editor.show(key, { ...city.getPascalBuilding(house), cottage: true });
    document.body.append(button);
    const apartmentButton = document.createElement('button');
    apartmentButton.textContent = 'Edit Apartments';
    apartmentButton.style.cssText = 'position:fixed;z-index:3;left:20px;top:50px';
    apartmentButton.onclick = () => editor.show(key, city.getPascalBuilding(annex));
    document.body.append(apartmentButton);
    const editOffice = () => editor.show(key, city.getPascalBuilding(office));
    window.qa = { applied, city, editor, BuildingInterior, WalkTraveller, ObstacleMap, office, getStackedPascalTemplate,
      readPascalBuilding, editOffice };
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173/');
  await page.getByRole('button',{name:'Edit Design',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Building Design'});
  const frame = page.frameLocator('iframe[title="Pascal building editor"]');
  await frame.getByText('Ground floor',{exact:true}).first().waitFor({timeout:25000});
  const src = await dialog.locator('iframe').getAttribute('src');
  assert.equal(new URL(src).origin, new URL(pascalUrl).origin);
  let api = projectApi = src.replace('/project/', '/api/scenes/');
  async function edit(update) {
    const result = await page.request.get(api);
    assert.equal(result.status(),200);
    const { graph, version } = await result.json();
    update(graph);
    const response = await page.request.put(api,{data:{graph,expectedVersion:version}});
    assert.equal(response.status(),200,await response.text());
  }
  await frame.getByText('Scene', {exact:true}).first().click();
  await frame.getByText('Wall 5',{exact:true}).first().click();
  await frame.getByText('Wall 5',{exact:true}).last().press('Delete');
  await dialog.getByText('CityZen updated',{exact:true}).waitFor();
  assert.ok(await page.evaluate(() => window.qa.applied.at(-1).plan.ground.walls.length < 8));
  await edit(graph => {
    const g = Object.values(graph.nodes);
    const partition = g.find(n => n.type==='wall' && n.thickness===0.2 && n.start[0]===n.end[0]);
    const roof = g.find(n=>n.type==='roof-segment');
    partition.thickness = 0.4;
    roof.pitch = 32;
  });
  await page.waitForFunction(() => window.qa.applied.at(-1)?.plan.roofs[0].pitch === 32 * Math.PI / 180);
  const verify = await page.evaluate(() => {
    const {city, BuildingInterior, applied} = window.qa;
    const [edited, other] = city.getFootprints();
    const room = new BuildingInterior(); room.enter(edited.entrance);
    return {
      target:applied.at(-1).id, pitch:applied.at(-1).plan.roofs[0].pitch,
      wall:room.group.children.some(child=>child.name==='partition'&&child.geometry.parameters.width===0.05),
      exterior:city.group.children.some(child=>child.name.startsWith('pascal-building-test-house')),
      independent:!other.entrance.liveBuilding
    };
  });
  assert.equal(verify.target,'test-house');
  assert.equal(verify.pitch,32*Math.PI/180);
  assert.ok(verify.wall && verify.exterior && verify.independent, JSON.stringify(verify));
  await edit(graph => {
    const ground = Object.values(graph.nodes).find(n=>n.type==='level'&&n.level===0);
    const wall = Object.values(graph.nodes).find(n=>n.type==='wall'&&n.parentId===ground.id);
    wall.end[1] += 1;
  });
  await dialog.getByText(/kept the last playable version/).waitFor();
  assert.equal(await page.evaluate(()=>window.qa.applied.length),2);
  await dialog.getByRole('button',{name:'Back to CityZen'}).click();
  await page.reload();
  await page.waitForFunction(()=>window.qa?.applied.length===1);
  assert.ok(await page.evaluate(()=>window.qa.city.getFootprints()[0].entrance.liveBuilding));
  await page.request.delete(projectApi);
  await page.getByRole('button', {name:'Edit Apartments',exact:true}).click();
  await frame.getByText('Floor 2',{exact:true}).first().waitFor({timeout:25000});
  await dialog.getByText('CityZen updated',{exact:true}).waitFor();
  api = (await dialog.locator('iframe').getAttribute('src')).replace('/project/', '/api/scenes/');
  const original = await page.evaluate(() => {
    const { city, WalkTraveller, ObstacleMap } = window.qa;
    const footprints = city.getFootprints();
    const apartment = footprints.find(box => box.entrance?.key.startsWith('apartments:'));
    const entrance = apartment.entrance;
    const t = new WalkTraveller();
    t.x = entrance.x + entrance.fx * 0.15;
    t.z = entrance.z + entrance.fz * 0.15;
    const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
    const world = { size: 30, obstacles: new ObstacleMap(30, footprints), surfaceAt: () => 'lot', onSidewalk: () => false,
      groundY: () => 0.035, traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} }, boats: { nearestRideable: () => null } };
    const use = () => t.update(1/60, { ...idle, use: true }, world);
    const takeLift = direction => {
      const arrow = t.environment.getObjectByName('lift-' + direction);
      t.x = t.interior.entrance.x + arrow.position.x;
      t.z = t.interior.entrance.z + arrow.position.z - 0.1;
      const prompt = t.prompt();
      use();
      return prompt;
    };
    use();
    const up = takeLift('up');
    const upAgain = takeLift('up');
    window.qa.apartment = { t, world, idle, takeLift, use };
    return { top: apartment.top, floor: t.interior.storeyName, up, upAgain, count: entrance.liveBuilding.floors.length, facing: [entrance.fx, entrance.fz] };
  });
  assert.deepEqual([original.count, original.floor, original.up, original.upAgain],
    [3, 'Floor 2', 'E: take lift to Floor 1', 'E: take lift to Floor 2']);
  assert.deepEqual(original.facing, [1, 0]);
  await edit(graph => {
    const nodes = Object.values(graph.nodes);
    const first = nodes.find(node => node.type === 'level' && node.level === 1);
    const second = nodes.find(node => node.type === 'level' && node.level === 2);
    const partition = nodes.find(node => node.type === 'wall' && node.parentId === second.id && node.thickness === 0.2);
    const shell = nodes.find(node => node.type === 'wall' && node.parentId === second.id && node.thickness === 0.32);
    first.height += 0.6;
    second.name = 'Penthouse';
    partition.thickness = 0.4;
    shell.slots = { a: 'library:siding-batten-charcoal', b: 'library:siding-batten-charcoal' };
  });
  await page.waitForFunction(() => window.qa.applied.at(-1)?.plan.floors.at(-1)?.name === 'Penthouse');
  const upper = await page.evaluate(() => {
    const { city, ObstacleMap, apartment, readPascalBuilding, getStackedPascalTemplate, office } = window.qa;
    const { t, world, idle, takeLift, use } = apartment;
    const boxes = city.getFootprints();
    const edited = boxes.find(box => box.entrance?.key.startsWith('apartments:'));
    world.obstacles = new ObstacleMap(30, boxes);
    t.update(1/60, idle, world);
    const stayed = t.interior.storeyName === 'Penthouse';
    const partition = t.environment.children.some(child => child.name === 'partition'
      && (child.geometry.parameters.width === 0.05 || child.geometry.parameters.depth === 0.05));
    const exteriorPaint = city.group.children.some(child => child.name.startsWith('pascal-building-apartments')
      && child.material.color?.getHex() === 0x4e5257);
    const atTop = !t.environment.getObjectByName('lift-up');
    takeLift('down');
    takeLift('down');
    const onGround = t.interior.storeyName === 'Ground floor';
    t.x = edited.entrance.x + edited.entrance.liveBuilding.ground.door.x;
    t.z = edited.entrance.z + 0.6;
    use();
    const returned = !t.environment.visible;
    const officeTarget = city.getPascalBuilding(office);
    const officeDesign = readPascalBuilding(getStackedPascalTemplate(officeTarget.initialFloors, officeTarget.office));
    return { top: edited.top, stayed, partition, exteriorPaint, atTop, onGround, returned,
      office: officeDesign.floors.length === 6 && officeDesign.ground.walls.length === 0 };
  });
  assert.ok(upper.top > original.top);
  for (const [key, value] of Object.entries(upper)) if (typeof value === 'boolean') assert.ok(value, key);
  await dialog.getByRole('button',{name:'Back to CityZen'}).click();
  await page.reload();
  await page.waitForFunction(() => window.qa?.applied.some(entry => entry.plan.floors.at(-1)?.name === 'Penthouse'));
  await page.request.delete(api);
  await page.evaluate(() => window.qa.editOffice());
  await frame.getByText('Floor 5',{exact:true}).first().waitFor({timeout:25000});
  await page.waitForFunction(() => window.qa.applied.some(entry => entry.id === 'office' && entry.plan.floors.length === 6));
  const officeApi = (await dialog.locator('iframe').getAttribute('src')).replace('/project/', '/api/scenes/');
  await dialog.getByRole('button',{name:'Back to CityZen'}).click();
  await page.request.delete(officeApi);
  assert.deepEqual(errors,[]);
  console.log('Pascal house and apartment autosaves updated their interiors and exteriors. Lift travel, floor-preserving refresh, local reload, and office template passed.');
} finally { await browser.close(); }
