// Requires the Vite dev server on 5173. See docs/fiesta-traffic.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-fiesta-qa';await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[];
async function instrument(page){
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.addInitScript(()=>{let state=123456789;Math.random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};});
 await page.route('**/src/world/Fiesta.ts*',async route=>{
  const response=await route.fetch();let source=await response.text();
  source=source.replace(/(function createFiesta\([^)]*\) \{)/,'$1\nif(globalThis.__fiestaBaseline) return null;');
  await route.fulfill({response,body:source});
 });
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+`\nwindow.__fiestaQA={sceneManager,cityRenderer,carManager,cameraController,
   seed:async()=>{
    const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('fiesta-qa','Fiesta traffic trial','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'qa-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);};
    for(let z=14;z<51;z+=6)for(let x=10;x<54;x++)add(BT.ROAD_STREET,x,z);
    for(let x=10;x<54;x+=6)for(let z=15;z<50;z++)if(!city.buildings.some(b=>b.position.x===x&&b.position.z===z))add(BT.ROAD_STREET,x,z);
    for(let z=15;z<50;z++)for(let x=11;x<53;x++){
     if(city.buildings.some(b=>b.position.x===x&&b.position.z===z))continue;
     add(x<25?BT.ZONE_RESIDENTIAL:x<37?BT.ZONE_COMMERCIAL:BT.ZONE_INDUSTRIAL,x,z,{density:ZoneDensity.LOW,developmentLevel:1+((x+z)%2)});
    }
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;
    buildMode.setCityState(city);cityRenderer.syncState(city);cameraController.frameCity(city);resourceBar.update(city.resources,city);utilityLayerEditor.update(city);
    lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);window.__fiestaQA.city=city;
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
    const car=carManager.cars.find(c=>c.fiestaColor!==undefined&&c.path.length>5);if(!car)throw new Error('No fiesta to frame');
    car.s=car.path.length*.5;car.seg=0;carManager.place(car);cameraController.target.set(car.x,0.05,car.z);
    cameraController.targetZoom=1.0;cameraController.pitch=cameraController.targetPitch=1.0;sceneManager.setFrustumSize(1.0);
   },
   stats:()=>({status:carManager.fiestaStatus,total:carManager.cars.length,fiestas:carManager.cars.filter(c=>c.mesh.name==='ford-fiesta-zetec-s').length,
    minis:carManager.cars.filter(c=>c.mesh.name==='mini-countryman-jcw').length,
    cheetahs:carManager.cars.filter(c=>c.mesh.name==='generic-supercar-cheetah').length,
    pickups:carManager.cars.filter(c=>c.mesh.name==='chevrolet-pickup').length,
    selected:carManager.cars.filter(c=>c.fiestaColor!==undefined).length,memory:{...sceneManager.renderer.info.memory}})
  };`});
 });
}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await instrument(page);
 await page.goto('http://127.0.0.1:5173/?world=fiesta-qa');await page.waitForFunction(()=>window.__fiestaQA);
 console.log('seed',await page.evaluate(()=>window.__fiestaQA.seed()));await page.waitForFunction(()=>window.__fiestaQA.stats().status==='ready');
 await page.evaluate(()=>window.__fiestaQA.fill());await page.waitForTimeout(700);
 const initial=await page.evaluate(()=>window.__fiestaQA.stats());
 if(initial.fiestas!==4||initial.minis!==4||initial.cheetahs!==4||initial.pickups!==4||initial.total!==24)throw new Error('Fiesta traffic mix is incorrect');
 await page.screenshot({path:path.join(output,'city.png')});await page.evaluate(()=>window.__fiestaQA.frame());await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'fiesta.png')});
 const movement=await page.evaluate(()=>{
  const q=window.__fiestaQA;const tracked=q.carManager.cars.filter(c=>c.fiestaColor!==undefined).map(c=>({car:c,x:c.x,z:c.z,yaw:c.yaw}));
  let distance=0,turning=false;
  for(let i=0;i<600;i++){
   q.carManager.update(1/60,q.city);
   for(const t of tracked){distance+=Math.hypot(t.car.x-t.x,t.car.z-t.z);turning ||= Math.abs(t.car.yaw-t.yaw)>.1;t.x=t.car.x;t.z=t.car.z;}
  }
  return {distance,turning};
 });
 if(movement.distance<1||!movement.turning)throw new Error('Fiestas did not drive and turn on routes');
 await page.evaluate(()=>{window.__fiestaQA.fill();window.__fiestaQA.cameraController.frameCity(window.__fiestaQA.city);});await page.waitForTimeout(700);
 const resources=await page.evaluate(async()=>{
  const q=window.__fiestaQA,before=q.stats().memory;
  for(let i=0;i<8;i++){q.fill();await new Promise(requestAnimationFrame);}
  return {before,after:q.stats().memory};
 });
 console.log('resources',resources);
 if(JSON.stringify(resources.before)!==JSON.stringify(resources.after))throw new Error('Resources grew after traffic rebuilds');
 const measurements=[];
 for(const baseline of [true,false,true,false]){
  await page.evaluate(b=>{window.__fiestaBaseline=b;window.__fiestaQA.fill();},baseline);await page.waitForTimeout(500);
  const stats=await page.evaluate(()=>window.__fiestaQA.stats());if(baseline&&stats.fiestas!==0)throw new Error('Baseline interception failed');
  measurements.push({baseline,...await page.evaluate(async()=>{
   const q=window.__fiestaQA,r=q.sceneManager.renderer;r.info.autoReset=false;r.info.reset();q.sceneManager.render();const draws=r.info.render.calls,triangles=r.info.render.triangles;r.info.autoReset=true;
   const frames=[];let last=performance.now();await new Promise(resolve=>{const frame=t=>{frames.push(t-last);last=t;if(frames.length<120)requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});frames.shift();frames.sort((a,b)=>a-b);
   return {draws,triangles,medianFrameMs:frames[Math.floor(frames.length/2)],p95FrameMs:frames[Math.floor(frames.length*.95)]};
  })});
 }
 const failed=await browser.newPage();await instrument(failed);await failed.route('**/models/fiesta/fiesta-doors.glb',r=>r.abort());
 await failed.goto('http://127.0.0.1:5173/?world=fiesta-fallback-qa');await failed.waitForFunction(()=>window.__fiestaQA);await failed.evaluate(()=>window.__fiestaQA.seed());await failed.waitForFunction(()=>window.__fiestaQA.stats().status==='failed');
 const fallback=await failed.evaluate(()=>window.__fiestaQA.stats());if(fallback.fiestas!==0||!fallback.total)throw new Error('Failure did not preserve procedural traffic');
 await failed.unroute('**/models/fiesta/fiesta-doors.glb');await failed.evaluate(()=>window.__fiestaQA.fill());await failed.waitForFunction(()=>window.__fiestaQA.stats().status==='ready');
 const cleared=await browser.newPage();await instrument(cleared);await cleared.route('**/models/fiesta/fiesta-doors.glb',async r=>{await new Promise(resolve=>setTimeout(resolve,500));await r.continue();});
 await cleared.goto('http://127.0.0.1:5173/?world=fiesta-clear-qa');await cleared.waitForFunction(()=>window.__fiestaQA);await cleared.evaluate(async()=>{await window.__fiestaQA.seed();window.__fiestaQA.carManager.clear();});await cleared.waitForFunction(()=>window.__fiestaQA.stats().status==='ready');
 if((await cleared.evaluate(()=>window.__fiestaQA.stats())).total)throw new Error('Cleared traffic reappeared after model load');
 if(errors.length)throw new Error(errors.join('\n'));
 const result={initial,movement,resources,measurements,fallbackRecovered:true,clearDuringLoad:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
