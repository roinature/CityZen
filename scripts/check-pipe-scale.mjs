// Isolated Three.js scene; requires Vite and Playwright. Writes previews to /tmp.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [T, pump, layout, { UtilityOverlay }, { buildServiceModelMesh }, { CITY_STYLES }, { GLTFLoader }] = await Promise.all([
    import('/node_modules/.vite/deps/three.js'), import('/src/world/PumpingStation.ts'), import('/src/world/PipeLayout.ts'),
    import('/src/world/UtilityOverlay.ts'), import('/src/world/ServiceModels.ts'), import('/src/world/CityStyle.ts'),
    import('/node_modules/.vite/deps/three_addons_loaders_GLTFLoader__js.js')
  ]);
  await pump.loadPumpingStation();
  const source = (await new GLTFLoader().loadAsync('/models/pumping-station/pumping-station.glb')).scene;
  const scale = pump.PUMP_METRES_TO_WORLD;
  const headers = ['buried_main_n9p3', 'buried_main_8p1'].map(name => {
    const bounds = new T.Box3().setFromObject(source.getObjectByName(name));
    return { min: bounds.min.multiplyScalar(scale).toArray(), max: bounds.max.multiplyScalar(scale).toArray() };
  });
  const scene = new T.Scene(); scene.background = new T.Color(0xdce4dd);
  scene.add(new T.HemisphereLight(0xffffff, 0x65836e, 3));
  const sun = new T.DirectionalLight(0xffefd9, 4); sun.position.set(-3, 8, 6); scene.add(sun);
  const ground = new T.Mesh(new T.PlaneGeometry(24,24), new T.MeshStandardMaterial({color:0x718b65}));
  ground.rotation.x = -Math.PI/2; ground.position.y = -.005; scene.add(ground);
  const grid = new T.GridHelper(24,24,0x9bb08e,0x9bb08e); grid.position.y=.002;scene.add(grid);
  const overlay = new UtilityOverlay(); scene.add(overlay.layerGroup); overlay.layerGroup.visible = true;
  const station = { id:'pump', type:'water_pump_station', position:{x:4,z:4}, placedBy:'qa', placedAt:0 };
  const lots = [station];
  // Exercise facility joins on every side plus straight runs, tees and isolated pipes.
  for(const [x,z] of [[3,4],[3,5],[6,4],[6,5],[4,3],[5,3],[4,6],[5,6],[2,4],[1,4],[1,5],[1,6],[7,4],[8,4],[8,5],[9,7]]) {
    lots.push({id:x+','+z,type:'utility_water_pipe',position:{x,z},placedBy:'qa',placedAt:0});
  }
  const waterPipeState = new Map(lots.slice(1).map(p=>[p.id,'pressurized']));
  overlay.buildPipeNetworkMesh({buildings:lots}, {gridSize:24,waterPipeState}, 'water');
  const model = buildServiceModelMesh('water_pump_station', CITY_STYLES.classic);
  model.position.set(5,0,5);scene.add(model);
  const tubes = overlay.layerGroup.getObjectByName('pipe-segments');
  const radius = tubes.geometry.parameters.radiusTop;
  const endpoints = [];
  for(let i=0;i<tubes.count;i++) {
    const matrix = new T.Matrix4();tubes.getMatrixAt(i,matrix);
    endpoints.push(...[-.5,.5].map(x=>new T.Vector3(x,0,0).applyMatrix4(matrix).sub(new T.Vector3(5,0,5)).toArray()));
  }
  const ports = [layout.pumpingStationConnection({x:1.5,z:.5}).at(-1),layout.pumpingStationConnection({x:1.5,z:-.5}).at(-1)];
  const renderer = new T.WebGLRenderer({antialias:true});renderer.setSize(1400,950);renderer.setPixelRatio(1);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  document.body.replaceChildren(renderer.domElement);
  const camera = new T.PerspectiveCamera(35,1400/950,.01,100);
  const render = (close=false) => { camera.position.set(...(close ? [7.8,2.8,8] : [10,7.5,12]));camera.lookAt(close?5.5:5,.05,5);renderer.render(scene,camera); };
  window.qa = { render, radius, height:layout.PIPE_HEIGHT, ports, headers, endpoints, tubes:tubes.count, elbows:overlay.layerGroup.getObjectByName('pipe-station-elbows').count };
  render();
` }));
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const result = await page.evaluate(() => {
    const {radius,height,ports,headers,endpoints,tubes,elbows}=window.qa;
    return {radius,height,ports,headers,endpoints,tubes,elbows};
  });
  assert.ok(result.radius < .04, 'Pipe radius matches station mains');
  for (let i=0; i<result.ports.length; i++) {
    const port=result.ports[i],bounds=result.headers[i];
    assert.ok(port.x >= bounds.min[0] && port.x <= bounds.max[0]);
    assert.ok(port.z >= bounds.min[2] && port.z <= bounds.max[2], 'Connector matches exported GLB orientation');
    assert.ok(result.endpoints.some(([x,y,z])=>Math.abs(x-port.x)<1e-5 && Math.abs(y-result.height)<1e-5 && Math.abs(z-port.z)<1e-5), 'Instanced pipe ends at the station fitting');
  }
  assert.ok(result.elbows > 0);
  assert.deepEqual(errors, []);
  await page.screenshot({path:'/tmp/cityzen-pipes-network.png'});
  await page.evaluate(()=>window.qa.render(true));
  await page.screenshot({path:'/tmp/cityzen-pipes-connectors.png'});
  console.log(JSON.stringify({radius:result.radius,height:result.height,tubes:result.tubes,elbows:result.elbows,browserErrors:errors}));
} finally { await browser.close(); }
