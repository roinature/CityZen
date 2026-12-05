// Requires a running Vite dev server. Optional Playwright installation via PLAYWRIGHT_MODULE.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-glink-qa';
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[];
const instrument=async page=>{
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+`\nwindow.__trainQA={sceneManager,cityRenderer,trainManager,cameraController,lighting,
   seed:async()=>{
    const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('train-qa','Glink tram trial','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'rail-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);return b;};
    const a=add(BT.RAIL_DEPOT,12,20,{orientation:'EW'});add(BT.RAIL_DEPOT,36,36,{orientation:'NS'});
    for(let x=14;x<=36;x++)add(BT.RAIL_ELECTRIFIED,x,20);
    for(let z=21;z<36;z++)add(BT.RAIL_ELECTRIFIED,36,z);
    for(let x=14;x<34;x++)add(BT.ROAD_STREET,x,24);
    for(let x=15;x<34;x++){add(BT.ZONE_RESIDENTIAL,x,25,{density:ZoneDensity.LOW,developmentLevel:1});add(BT.ZONE_INDUSTRIAL,x,27,{density:ZoneDensity.LOW,developmentLevel:1});}
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;cityRenderer.syncState(city);buildMode.setCityState(city);
    resourceBar.update(city.resources,city);utilityLayerEditor.update(city);lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);
    trainManager.clear();trainManager.nextId=2;trainManager.setMaxTrains(1);trainManager.spawnCooldown=999;trainManager.ensureGlinkModel();
    const trainId=trainManager.dispatchFrom(a.id,city);if(trainId===null)throw new Error('Could not dispatch fixture train');
    for(let i=0;i<120;i++)trainManager.update(1/60,city);
    const train=trainManager.trains[0];window.__trainQA.city=city;
    return {buildings:city.buildings.length,trainId,cars:train.cars.length};
   },
   frame:(curve=false)=>{
    const t=trainManager.trains[0];let s=5;
    if(curve){let i=t.path.xs.findIndex((x,i)=>i>0&&x>35.5&&t.path.zs[i]>20.45&&t.path.zs[i]<21.4);if(i<0)throw new Error('No curved segment found');s=t.path.ss[i]+0.3;}
    t.s=s;t.age=4;trainManager.positionCars(t);
    cameraController.target.set(t.x,0.12,t.z);cameraController.targetZoom=1.5;cameraController.pitch=cameraController.targetPitch=0.55;sceneManager.setFrustumSize(2.0);
    return t.cars.map(c=>({x:c.mesh.position.x,z:c.mesh.position.z,yaw:c.mesh.rotation.y}));
   },
   stats:()=>({status:trainManager.glinkStatus,trains:trainManager.trains.map(t=>({id:t.id,kind:t.kind,cars:t.cars.map(c=>({name:c.mesh.name,windowIntensity:c.windowMats[0]?.emissiveIntensity,lamp:c.lampMat?.emissive.getHex(),cabRotation:c.mesh.children[0]?.rotation.y}))})),memory:{...sceneManager.renderer.info.memory}}),
   respawn:()=>{trainManager.clear();trainManager.nextId=2;trainManager.spawnCooldown=999;trainManager.dispatchFrom(cityState.buildings[0].id,cityState);for(let i=0;i<120;i++)trainManager.update(1/60,cityState);},
   setNight:night=>{isNight=night;lighting.setNight(night);sceneManager.setDayNight(night);trainManager.setNight(night);}
  };`});
 });
};
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await instrument(page);
 await page.goto('http://127.0.0.1:5173/?world=glink-qa');await page.waitForFunction(()=>window.__trainQA);
 console.log('seed',await page.evaluate(()=>window.__trainQA.seed()));
 await page.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 const initial=await page.evaluate(()=>window.__trainQA.stats());
 if(initial.trains[0].cars.length!==7||initial.trains[0].cars.some(c=>c.name!=='glink-articulated-section'))throw new Error('Imported train formation did not load');
 await page.evaluate(()=>window.__trainQA.frame());await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'straight.png')});
 const curve=await page.evaluate(()=>window.__trainQA.frame(true));await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'curve.png')});
 if(Math.abs(curve[0].yaw-curve[1].yaw)<0.01)throw new Error('Carriages did not articulate on curve');
 await page.evaluate(()=>window.__trainQA.setNight(true));await page.waitForTimeout(1400);await page.screenshot({path:path.join(output,'night.png')});
 const night=await page.evaluate(()=>window.__trainQA.stats());
 if(night.trains[0].cars.some(c=>c.windowIntensity!==0.28))throw new Error('Night windows did not update');
 const reversal=await page.evaluate(()=>{
  const q=window.__trainQA,m=q.trainManager,t=m.trains[0];const first=t.cars[0];let reversed=false;
  t.s=0;t.phase='running';t.v=1;
  for(let i=0;i<4800;i++){
   m.update(1/30,q.city);
   if(t.cars[0]!==first){reversed=true;break;}
  }
  return {reversed,head:t.cars[0].mesh.children[0].rotation.y,tail:t.cars[t.cars.length-1].mesh.children[0].rotation.y,
   headLamp:t.cars[0].lampMat.emissive.getHex(),tailLamp:t.cars[t.cars.length-1].lampMat.emissive.getHex()};
 });
 if(!reversal.reversed||reversal.head!==0||Math.abs(reversal.tail-Math.PI)>.001)throw new Error('Terminus reversal orientation failed');
 await page.evaluate(()=>{window.__trainQA.setNight(false);window.__trainQA.respawn();window.__trainQA.frame();});await page.waitForTimeout(1400);
 const resources=await page.evaluate(async()=>{
  const q=window.__trainQA;const before=q.stats().memory;
  for(let i=0;i<12;i++){q.respawn();await new Promise(requestAnimationFrame);}
  const after=q.stats().memory;
  return {before,after};
 });
 if(JSON.stringify(resources.before)!==JSON.stringify(resources.after))throw new Error('Resources grew during train respawns');
 // Same route and camera; compare matching seven-section geometry in the production game renderer.
 const measurements=[];
 for(let repeat=0;repeat<2;repeat++){
  await page.evaluate(async()=>{
   const q=window.__trainQA;q.trainManager.clear();q.trainManager.spawnCooldown=999;
   q.respawn();q.frame();
  });
  await page.waitForTimeout(500);
  measurements.push({importedOnly:true,...await page.evaluate(async()=>{
   const q=window.__trainQA,r=q.sceneManager.renderer;r.info.autoReset=false;r.info.reset();q.sceneManager.render();
   const draws=r.info.render.calls,triangles=r.info.render.triangles;r.info.autoReset=true;
   const frames=[];let last=performance.now();await new Promise(resolve=>{const tick=t=>{frames.push(t-last);last=t;if(frames.length<120)requestAnimationFrame(tick);else resolve();};requestAnimationFrame(tick);});frames.shift();frames.sort((a,b)=>a-b);
   return {draws,triangles,medianFrameMs:frames[Math.floor(frames.length/2)],p95FrameMs:frames[Math.floor(frames.length*.95)]};
  })});
 }
 const failed=await browser.newPage({viewport:{width:1000,height:700}});await instrument(failed);
 await failed.route('**/models/glink/*.glb',r=>r.abort());
 await failed.goto('http://127.0.0.1:5173/?world=glink-failure-qa');await failed.waitForFunction(()=>window.__trainQA);await failed.evaluate(()=>window.__trainQA.seed());
 await failed.waitForFunction(()=>window.__trainQA.stats().status==='failed');
 const fallback=await failed.evaluate(()=>window.__trainQA.stats());
 if(fallback.trains.flatMap(t=>t.cars).some(c=>c.name!=='train-model-loading'))throw new Error('Failed download displayed substitute stock');
 await failed.unroute('**/models/glink/*.glb');await failed.evaluate(()=>window.__trainQA.respawn());
 await failed.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 const cleared=await browser.newPage();await instrument(cleared);
 await cleared.route('**/models/glink/*.glb',async r=>{await new Promise(resolve=>setTimeout(resolve,500));await r.continue();});
 await cleared.goto('http://127.0.0.1:5173/?world=glink-clear-qa');await cleared.waitForFunction(()=>window.__trainQA);
 await cleared.evaluate(async()=>{await window.__trainQA.seed();window.__trainQA.trainManager.clear();});
 await cleared.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 if((await cleared.evaluate(()=>window.__trainQA.stats())).trains.length)throw new Error('Cleared trains reappeared after load');
 if(errors.length)throw new Error(errors.join('\n'));
 const coexistence=await page.evaluate(()=>{
  const q=window.__trainQA,m=q.trainManager;m.clear();m.nextId=1;m.spawnCooldown=999;
  const one=m.dispatchFrom(q.city.buildings[0].id,q.city);
  const first=m.trains[0];first.s=10;first.age=4;m.positionCars(first);
  const two=m.dispatchFrom(q.city.buildings[0].id,q.city);
  return {ids:[one,two],models:m.trains.map(t=>t.commuterModel),counts:m.trains.map(t=>t.cars.length)};
 });
 if(coexistence.ids.some(id=>id===null)||!coexistence.models.includes('glink')||!coexistence.models.includes('transperth'))throw new Error('Fleet mixing failed');
 const result={initial,curve,night,reversal,resources,measurements,coexistence,failedDownloadRecovered:true,clearDuringLoad:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
