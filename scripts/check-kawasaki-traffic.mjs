// Requires the Vite dev server on 5173. See docs/kawasaki-traffic.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-kawasaki-qa';await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[];
async function instrument(page){
 await page.routeWebSocket(/ws:\/\/(localhost|127\.0\.0\.1):5173/, socket => socket.close());
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.addInitScript(()=>{let state=123456789;Math.random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};});
 await page.route('**/src/world/KawasakiNinja.ts*',async route=>{
  const response=await route.fetch();let source=await response.text();
  source=source.replace(/(function createKawasakiNinja\([^)]*\) \{)/,'$1\nif(globalThis.__kawasakiBaseline) return null;');
  await route.fulfill({response,body:source});
 });
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+`\nwindow.__kawasakiQA={sceneManager,cityRenderer,carManager,cameraController,
   seed:async()=>{
    const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('kawasaki-qa','KawasakiNinja traffic trial','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'qa-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);};
    for(let z=14;z<51;z+=6)for(let x=10;x<54;x++)add(BT.ROAD_STREET,x,z);
    for(let x=10;x<54;x+=6)for(let z=15;z<50;z++)if(!city.buildings.some(b=>b.position.x===x&&b.position.z===z))add(BT.ROAD_STREET,x,z);
    for(let z=15;z<50;z++)for(let x=11;x<53;x++){
     if(city.buildings.some(b=>b.position.x===x&&b.position.z===z))continue;
     add(x<25?BT.ZONE_RESIDENTIAL:x<37?BT.ZONE_COMMERCIAL:BT.ZONE_INDUSTRIAL,x,z,{density:ZoneDensity.LOW,developmentLevel:1+((x+z)%2)});
    }
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;
    buildMode.setCityState(city);cityRenderer.syncState(city);cameraController.frameCity(city);resourceBar.update(city.resources,city);utilityLayerEditor.update(city);
    lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);window.__kawasakiQA.city=city;
    for(let i=0;i<600;i++)carManager.update(1/60,city);
    return {buildings:city.buildings.length,cars:carManager.cars.length};
   },
   fill:()=>{
    carManager.clear();carManager.syncNetwork(cityState,0);carManager.setMaxCars(24);
    const random=Math.random;let rng=987654321;Math.random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return(rng>>>0)/4294967296;};
    for(let i=0;i<1000&&carManager.cars.length<24;i++){
     const car=carManager.spawnCar(carManager.network);if(car){car.age=3;carManager.cars.push(car);}
    }
    Math.random=random;
    if(carManager.cars.length!==24)throw new Error('Could not populate test traffic');
   },
   frame:()=>{
    const car=carManager.cars.find(c=>c.kawasaki&&c.path.length>5);if(!car)throw new Error('No kawasaki to frame');
    car.s=car.path.length*.5;car.seg=0;carManager.place(car);cameraController.target.set(car.x,0.05,car.z);
    cameraController.targetZoom=1.0;cameraController.pitch=cameraController.targetPitch=1.0;sceneManager.setFrustumSize(1.0);
   },
   stats:()=>({status:carManager.kawasakiStatus,total:carManager.cars.length,kawasakis:carManager.cars.filter(c=>c.mesh.name==='kawasaki-ninja-zx10r-2007').length,
    minis:carManager.cars.filter(c=>c.mesh.name==='mini-countryman-jcw').length,
    cheetahs:carManager.cars.filter(c=>c.mesh.name==='generic-supercar-cheetah').length,
    pickups:carManager.cars.filter(c=>c.mesh.name==='chevrolet-pickup').length,
    selected:carManager.cars.filter(c=>c.kawasaki).length,memory:{...sceneManager.renderer.info.memory}})
  };`});
 });
}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await instrument(page);
 await page.goto('http://127.0.0.1:5173/?world=kawasaki-qa');await page.waitForFunction(()=>window.__kawasakiQA);
 console.log('seed',await page.evaluate(()=>window.__kawasakiQA.seed()));await page.waitForFunction(()=>window.__kawasakiQA.stats().status==='ready');
 await page.evaluate(()=>window.__kawasakiQA.fill());await page.waitForTimeout(700);
 const initial=await page.evaluate(()=>window.__kawasakiQA.stats());
 const appearance = await page.evaluate(() => {
  const bike = window.__kawasakiQA.carManager.cars.find(c => c.kawasaki).mesh;
  const materials = new Map();
  bike.traverse(child => {
   if (!child.isMesh || child.name === 'contact-shadow') return;
   for (const m of Array.isArray(child.material) ? child.material : [child.material]) materials.set(m.name, m.color?.toArray());
  });
  return Object.fromEntries(materials);
 });
 const green = appearance['Kawasaki lime green fairings'];
 if (!green || green[1] <= green[0] * 3) throw new Error('Kawasaki green finish missing');
 for (const name of ['Black rubber and saddle', 'Brushed alloy frame and engine']) {
  if (!appearance[name]) throw new Error('Missing motorcycle/rider material: ' + name);
 }

 await page.waitForFunction(() => window.__kawasakiQA.carManager.cars.filter(c => c.kawasaki).every(c => { let found = false; c.mesh.traverse(n => { found ||= !!n.isSkinnedMesh; }); return found; }));
 const skinnedRiders = await page.evaluate(() => window.__kawasakiQA.carManager.cars.filter(c => c.kawasaki).every(c => { let found = false; c.mesh.traverse(n => { found ||= !!n.isSkinnedMesh; }); return found; }));
 if (!skinnedRiders) throw new Error('Motorcycles must have independent skinned riders');
 if(initial.kawasakis<1||initial.kawasakis!==initial.selected||initial.total!==24)throw new Error('KawasakiNinja traffic mix is incorrect');
 await page.screenshot({path:path.join(output,'city.png')});await page.evaluate(()=>window.__kawasakiQA.frame());await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'kawasaki.png')});
 const movement=await page.evaluate(()=>{
  const q=window.__kawasakiQA;const tracked=q.carManager.cars.filter(c=>c.kawasaki).map(c=>({car:c,x:c.x,z:c.z,yaw:c.yaw}));
  let distance=0,turning=false;
  for(let i=0;i<600;i++){
   q.carManager.update(1/60,q.city);
   for(const t of tracked){distance+=Math.hypot(t.car.x-t.x,t.car.z-t.z);turning ||= Math.abs(t.car.yaw-t.yaw)>.1;t.x=t.car.x;t.z=t.car.z;}
  }
  return {distance,turning};
 });
 if(movement.distance<1||!movement.turning)throw new Error('Kawasaki motorcycles did not drive and turn on routes');
 await page.evaluate(()=>{window.__kawasakiQA.fill();window.__kawasakiQA.cameraController.frameCity(window.__kawasakiQA.city);});await page.waitForTimeout(700);
 const resources=await page.evaluate(async()=>{
  const q=window.__kawasakiQA,before=q.stats().memory;
  for(let i=0;i<8;i++){q.fill();await new Promise(requestAnimationFrame);}
  return {before,after:q.stats().memory};
 });
 console.log('resources',resources);
 if(resources.after.geometries>resources.before.geometries||resources.after.textures>resources.before.textures)throw new Error('Resources grew after traffic rebuilds');
 const measurements=[];
 for(const baseline of [true,false,true,false]){
  await page.evaluate(b=>{window.__kawasakiBaseline=b;window.__kawasakiQA.fill();},baseline);await page.waitForTimeout(500);
  const stats=await page.evaluate(()=>window.__kawasakiQA.stats());if(baseline&&stats.kawasakis!==0)throw new Error('Baseline interception failed');
  measurements.push({baseline,...await page.evaluate(async()=>{
   const q=window.__kawasakiQA,r=q.sceneManager.renderer;r.info.autoReset=false;r.info.reset();q.sceneManager.render();const draws=r.info.render.calls,triangles=r.info.render.triangles;r.info.autoReset=true;
   const frames=[];let last=performance.now();await new Promise(resolve=>{const frame=t=>{frames.push(t-last);last=t;if(frames.length<120)requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});frames.shift();frames.sort((a,b)=>a-b);
   return {draws,triangles,medianFrameMs:frames[Math.floor(frames.length/2)],p95FrameMs:frames[Math.floor(frames.length*.95)]};
  })});
 }
 const failed=await browser.newPage();await instrument(failed);await failed.route('**/models/kawasaki-ninja/kawasaki-ninja.glb',r=>r.abort());
 await failed.goto('http://127.0.0.1:5173/?world=kawasaki-fallback-qa');await failed.waitForFunction(()=>window.__kawasakiQA);await failed.evaluate(()=>window.__kawasakiQA.seed());await failed.waitForFunction(()=>window.__kawasakiQA.stats().status==='failed');
 await failed.evaluate(()=>window.__kawasakiQA.fill());
 const fallback=await failed.evaluate(()=>window.__kawasakiQA.stats());if(fallback.kawasakis!==0||!fallback.total)throw new Error('Failure did not preserve the remaining imported fleet');
 await failed.unroute('**/models/kawasaki-ninja/kawasaki-ninja.glb');await failed.evaluate(()=>window.__kawasakiQA.fill());await failed.waitForFunction(()=>window.__kawasakiQA.stats().status==='ready');
 const cleared=await browser.newPage();await instrument(cleared);await cleared.route('**/models/kawasaki-ninja/kawasaki-ninja.glb',async r=>{await new Promise(resolve=>setTimeout(resolve,500));await r.continue();});
 await cleared.goto('http://127.0.0.1:5173/?world=kawasaki-clear-qa');await cleared.waitForFunction(()=>window.__kawasakiQA);await cleared.evaluate(async()=>{await window.__kawasakiQA.seed();window.__kawasakiQA.carManager.clear();});await cleared.waitForFunction(()=>window.__kawasakiQA.stats().status==='ready');
 if((await cleared.evaluate(()=>window.__kawasakiQA.stats())).total)throw new Error('Cleared traffic reappeared after model load');
 if(errors.length)throw new Error(errors.join('\n'));
 const result={initial,appearance,movement,resources,measurements,fallbackRecovered:true,clearDuringLoad:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
