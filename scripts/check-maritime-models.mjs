// Isolated model preview; does not read or modify city saves. Requires Vite on 5173.
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-maritime-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
  await page.route('http://localhost:5173/', route => route.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0;background:#19292e"><script type="module">window.ready=true</script></body></html>' }));
  await page.goto('http://localhost:5173/');
  await page.waitForFunction(() => window.ready);
  const results = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const { buildServiceModelMesh } = await import('/src/world/ServiceModels.ts');
    const { CITY_STYLES } = await import('/src/world/CityStyle.ts');
    const { createBoatMesh } = await import('/src/world/BoatManager.ts');
    const { maritimeSlots } = await import('/src/world/MaritimeLayout.ts');
    const { loadCargoShip } = await import('/src/world/CargoShip.ts');
    const { BuildingType: B, CELL_SIZE: S } = await import('/@fs/Users/roibenhaim/Documents/GitHub/CityZen/shared/src/index.ts');
    await loadCargoShip();
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1600, 1100); renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.outputColorSpace = T.SRGBColorSpace; renderer.setClearColor(0x24383f);
    document.body.appendChild(renderer.domElement);
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xcbdde8, 0x505946, 2.3));
    const sun = new T.DirectionalLight(0xffefcc, 3); sun.position.set(-5*S, 12*S, -8*S); sun.castShadow = true;
    sun.shadow.mapSize.set(2048,2048); Object.assign(sun.shadow.camera,{left:-12*S,right:12*S,top:12*S,bottom:-12*S,far:35*S}); sun.shadow.bias=-.0005; scene.add(sun);
    const results = [];
    const types = [B.WATERFRONT_PORT, B.WATERFRONT_FERRY, B.WATERFRONT_MARINA, B.WATERFRONT_DOCK];
    for (let i=0;i<types.length;i++) {
      const tileStart=scene.children.length;
      const type=types[i], x=(i%2 ? 3.1 : -3.1)*S, z=(i<2 ? -3.6 : 3.6)*S;
      const model=buildServiceModelMesh(type,CITY_STYLES.classic,'EW','N'); model.position.set(x,0,z); scene.add(model);
      const water = new T.Mesh(new T.BoxGeometry(5.6*S,.018*S,6.6*S),new T.MeshStandardMaterial({color:0x306275,roughness:.36,metalness:.12}));
      water.position.set(x,-.025*S,z-.7*S); water.receiveShadow=true; scene.add(water);
      const land=new T.Mesh(new T.BoxGeometry(5.6*S,.06*S,1.8*S),new T.MeshStandardMaterial({color:0x777b69,roughness:1}));land.position.set(x,-.03*S,z+1.9*S);scene.add(land);
      for (const slot of maritimeSlots(type)) {
        const marker=model.getObjectByName('berth-'+slot.suffix); const pos=marker.getWorldPosition(new T.Vector3());
        const {group,wake}=createBoatMesh(slot.kinds[0]); wake.visible=false; group.scale.setScalar(S); group.position.copy(pos); group.rotation.y=slot.bowIn?-Math.PI/2:0;scene.add(group);
      }
      for (const object of scene.children.slice(tileStart)) object.userData.previewTile=i;
      let meshes=0;model.traverse(o=>{if(o.isMesh)meshes++});results.push({type,meshes});
      const label=document.createElement('div');label.textContent=['CARGO PORT','FERRY TERMINAL','MARINA','FISHING DOCK'][i];
      Object.assign(label.style,{position:'absolute',left:(i%2? '61%':'15%'),top:(i<2?'3%':'54%'),color:'#e0e7dd',font:'600 18px system-ui',letterSpacing:'3px'});document.body.appendChild(label);
    }
    const camera=new T.OrthographicCamera(-9*S,9*S,6.2*S,-6.2*S,.1,100*S);
    camera.position.set(8*S,15*S,-19*S);camera.lookAt(0,0,0);renderer.setScissorTest(true);
    for (let i=0;i<types.length;i++) {
      const x=(i%2 ? 3.1 : -3.1)*S, z=(i<2 ? -3.6 : 3.6)*S;
      const view=new T.OrthographicCamera(-3.3*S,3.3*S,2.27*S,-2.27*S,.1,100*S);
      view.position.set(x+4*S,7*S,z-8*S); view.lookAt(x,0,z-.4*S);
      for (const object of scene.children) if (object.userData.previewTile !== undefined) object.visible=object.userData.previewTile===i;
      renderer.setViewport((i%2)*800,i<2?550:0,800,550);
      renderer.setScissor((i%2)*800,i<2?550:0,800,550);renderer.render(scene,view);
    }
    return results;
  });
  await page.screenshot({ path: `${output}/maritime-buildings.png` });
  await fs.writeFile(`${output}/results.json`, JSON.stringify(results,null,2));
  console.log(JSON.stringify({output,results},null,2));
} finally { await browser.close(); }
