// Requires a running Vite dev server. Optional Playwright installation via PLAYWRIGHT_MODULE.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-old-tram-qa';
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
    const city=new CityRoom('train-qa','Vintage electric tram','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'rail-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);return b;};
    const a=add(BT.RAIL_DEPOT,12,20,{orientation:'EW'});add(BT.RAIL_DEPOT,36,36,{orientation:'NS'});
    for(let x=14;x<=36;x++)add(BT.RAIL_ELECTRIFIED,x,20);
    for(let z=21;z<36;z++)add(BT.RAIL_ELECTRIFIED,36,z);
    for(let x=14;x<34;x++)add(BT.ROAD_STREET,x,24);
    for(let x=15;x<34;x++){add(BT.ZONE_RESIDENTIAL,x,25,{density:ZoneDensity.LOW,developmentLevel:1});add(BT.ZONE_INDUSTRIAL,x,27,{density:ZoneDensity.LOW,developmentLevel:1});}
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;cityRenderer.syncState(city);buildMode.setCityState(city);
    resourceBar.update(city.resources,city);utilityLayerEditor.update(city);lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);
    trainManager.clear();trainManager.nextId=3;trainManager.setMaxTrains(1);trainManager.spawnCooldown=999;trainManager.ensureOldTramModel();
    const trainId=trainManager.dispatchFrom(a.id,city);if(trainId===null)throw new Error('Could not dispatch fixture train');
    for(let i=0;i<120;i++)trainManager.update(1/60,city);
    const train=trainManager.trains[0];window.__trainQA.city=city;
    return {buildings:city.buildings.length,trainId,cars:train.cars.length};
   },
   frame:(curve=false)=>{
    const t=trainManager.trains[0];let s=5;
    if(curve){let i=t.path.xs.findIndex((x,i)=>i>0&&x>35.5&&t.path.zs[i]>20.45&&t.path.zs[i]<21.4);if(i<0)throw new Error('No curved segment found');s=t.path.ss[i]+0.3;}
    t.s=s;t.age=4;trainManager.positionCars(t);
    cameraController.target.set(t.x,0.12,t.z);cameraController.targetZoom=1.5;cameraController.pitch=cameraController.targetPitch=0.55;sceneManager.setFrustumSize(1.5);
    return t.cars.map(c=>({x:c.mesh.position.x,z:c.mesh.position.z,yaw:c.mesh.rotation.y}));
   },
   stats:()=>({status:trainManager.oldTramStatus,trains:trainManager.trains.map(t=>({id:t.id,kind:t.kind,cars:t.cars.map(c=>({name:c.mesh.name,windowIntensity:c.windowMats[0]?.emissiveIntensity,lamp:c.lampMat?.emissive.getHex(),cabRotation:c.mesh.children[0]?.rotation.y}))})),memory:{...sceneManager.renderer.info.memory}}),
   respawn:()=>{trainManager.clear();trainManager.nextId=3;trainManager.spawnCooldown=999;trainManager.dispatchFrom(cityState.buildings[0].id,cityState);for(let i=0;i<120;i++)trainManager.update(1/60,cityState);},
   setNight:night=>{isNight=night;lighting.setNight(night);sceneManager.setDayNight(night);trainManager.setNight(night);}
  };`});
 });
};
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await instrument(page);
 await page.goto('http://127.0.0.1:5173/?world=old-tram-qa');await page.waitForFunction(()=>window.__trainQA);
 console.log('seed',await page.evaluate(()=>window.__trainQA.seed()));
 await page.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 const initial=await page.evaluate(()=>window.__trainQA.stats());
 if(initial.trains[0].cars.length!==1||initial.trains[0].cars.some(c=>c.name!=='old-electric-tram'))throw new Error('Imported train formation did not load');
 await page.evaluate(()=>window.__trainQA.frame());await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'straight.png')});
 const curve=await page.evaluate(()=>window.__trainQA.frame(true));await page.waitForTimeout(600);await page.screenshot({path:path.join(output,'curve.png')});
 if(Math.abs(curve[0].yaw)<0.1)throw new Error('Tram did not follow curved track');
 await page.evaluate(()=>window.__trainQA.setNight(true));await page.waitForTimeout(1400);await page.screenshot({path:path.join(output,'night.png')});
 const night=await page.evaluate(()=>window.__trainQA.stats());
 if(night.trains[0].cars.some(c=>c.windowIntensity!==0.24))throw new Error('Night windows did not update');
 const reversal=await page.evaluate(()=>{
  const q=window.__trainQA,m=q.trainManager,t=m.trains[0],originalPath=t.path;let reversed=false;
  t.s=0;t.phase='running';t.v=1;
  for(let i=0;i<4800;i++){m.update(1/30,q.city);if(t.path!==originalPath){reversed=true;break;}}
  return {reversed,bodyRotation:t.cars[0].mesh.children[0].rotation.y,headLamp:t.cars[0].lampMat.emissive.getHex(),model:t.commuterModel};
 });
 if(!reversal.reversed||Math.abs(reversal.bodyRotation-Math.PI)>.001)throw new Error('Single-car terminus reversal failed');
 await page.evaluate(()=>{window.__trainQA.setNight(false);window.__trainQA.respawn();window.__trainQA.frame();});await page.waitForTimeout(1400);
 const resources=await page.evaluate(async()=>{
  const q=window.__trainQA;const before=q.stats().memory;
  for(let i=0;i<12;i++){q.respawn();await new Promise(requestAnimationFrame);}
  const after=q.stats().memory;
  return {before,after};
 });
 if(JSON.stringify(resources.before)!==JSON.stringify(resources.after))throw new Error('Resources grew during train respawns');
 // Same route and camera; compare single-car tram geometry in the production game renderer.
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
 const restrictions=await page.evaluate(async root=>{
  const {RailNetwork}=await import('/src/world/RailNetwork.ts');
  const {BuildingType:BT,setGridBuilding}=await import('/@fs'+root+'/shared/src/index.ts');
  let serial=0;const item=(type,x,z,extra={})=>({id:'electric-qa-'+serial++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra});
  const line=[];for(let x=10;x<=34;x++)line.push(item(x===18?BT.RAIL_TRACK:BT.RAIL_ELECTRIFIED,x,20));
  const startKey='12,20',goalKey='32,20';
  const route=(net,only=true)=>net.findRoute(net.tiles.get(startKey),[0],net.tiles.get(goalKey),{electrifiedOnly:only});
  const plain=new RailNetwork(line,64);if(route(plain)!==null||!route(plain,false))throw new Error('Unwired gap was accepted or standard trains were blocked');
  const detour=[...line];for(let z=21;z<=25;z++){detour.push(item(BT.RAIL_ELECTRIFIED,14,z));detour.push(item(BT.RAIL_ELECTRIFIED,22,z));}
  for(let x=15;x<22;x++)detour.push(item(BT.RAIL_ELECTRIFIED,x,25));
  const wired=new RailNetwork(detour,64),path=route(wired);
  if(!path||path.some(s=>!s.tile.isElectrified)||!path.some(s=>s.tile.z===25))throw new Error('Electric detour was not found');
  const crossingLine=line.map(b=>({...b,type:b.position.x===18?BT.RAIL_CROSSING:BT.RAIL_ELECTRIFIED}));
  if(route(new RailNetwork(crossingLine,64)))throw new Error('Unwired level crossing accepted');
  const wiredCrossing=line.map(b=>({...b,type:BT.RAIL_ELECTRIFIED}));wiredCrossing.push(item(BT.ROAD_STREET,18,20));
  const crossingNet=new RailNetwork(wiredCrossing,64);if(!route(crossingNet)||!crossingNet.tiles.get('18,20').isCrossing)throw new Error('Wired road crossing rejected');
  const stations=[...wiredCrossing,item(BT.RAIL_DEPOT,10,20,{orientation:'EW'}),item(BT.RAIL_DEPOT,32,20,{orientation:'EW'})];
  const stationNet=new RailNetwork(stations,64);
  if(stationNet.stops.some(s=>!s.centerTile.isElectrified))throw new Error('Wired platform inheritance failed');
  // Return trips must not choose a connected non-electric branch beyond the far depot.
  const q=window.__trainQA,m=q.trainManager;
  for(let z=38;z<45;z++){const b=item(BT.RAIL_TRACK,36,z);q.city.buildings.push(b);setGridBuilding(q.city.grid,b);}
  const third=item(BT.RAIL_DEPOT,36,45,{orientation:'NS'});q.city.buildings.push(third);setGridBuilding(q.city.grid,third);
  q.respawn();const t=m.trains[0];let last=t.path,legs=0;
  for(let i=0;i<4800;i++){
   m.update(1/30,q.city);
   if(t.path!==last){legs++;last=t.path;}
   if(t.destBuildingId===third.id||t.path.cellKeys.some(key=>!m.network.tiles.get(key)?.isElectrified))throw new Error('Tram return trip used non-electric branch');
  }
  if(legs<2||t.leaving>=0)throw new Error('Tram did not continue electric-only return trips');
  // Removing wiring from an active route stops the tram before it reaches the gap.
  const gap=q.city.buildings.find(b=>b.position.x===25&&b.position.z===20);gap.type=BT.RAIL_TRACK;
  m.clear();m.nextId=3;m.spawnCooldown=999;const fallbackId=m.dispatchFrom(q.city.buildings[0].id,q.city);
  const fallbackModel=m.trains[0]?.commuterModel;
  if(fallbackId===null||fallbackModel!=='transperth')throw new Error('Old tram spawned on mixed rail');
  m.clear();m.nextId=2;m.dispatchFrom(q.city.buildings[0].id,q.city);
  if(m.trains[0]?.commuterModel!=='transperth')throw new Error('Glink tram spawned on mixed rail');
  gap.type=BT.RAIL_ELECTRIFIED;q.respawn();const running=m.trains[0];running.s=5;running.age=4;m.positionCars(running);const before=running.s;
  gap.type=BT.RAIL_TRACK;m.update(1/30,q.city);
  if(running.leaving<0||running.s!==before||running.v!==0)throw new Error('Tram continued after wiring was removed: '+JSON.stringify({model:running.commuterModel,before,after:running.s,leaving:running.leaving,v:running.v,gap:gap.type}));
  return {unwiredGapRejected:true,electricDetour:true,unwiredCrossingRejected:true,wiredCrossingAccepted:true,wiredPlatforms:true,electricReturnLegs:legs,mixedRailUsesRegularTrain:true,bothTramsRestricted:true,wireRemovalStopsTram:true};
 },root);
 const failed=await browser.newPage({viewport:{width:1000,height:700}});await instrument(failed);
 await failed.route('**/models/old-tram/*.glb',r=>r.abort());
 await failed.goto('http://127.0.0.1:5173/?world=old-tram-failure-qa');await failed.waitForFunction(()=>window.__trainQA);await failed.evaluate(()=>window.__trainQA.seed());
 await failed.waitForFunction(()=>window.__trainQA.stats().status==='failed');
 const fallback=await failed.evaluate(()=>window.__trainQA.stats());
 if(fallback.trains.flatMap(t=>t.cars).some(c=>c.name!=='train-model-loading'))throw new Error('Failed download displayed substitute stock');
 await failed.unroute('**/models/old-tram/*.glb');await failed.evaluate(()=>window.__trainQA.respawn());
 await failed.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 const cleared=await browser.newPage();await instrument(cleared);
 await cleared.route('**/models/old-tram/*.glb',async r=>{await new Promise(resolve=>setTimeout(resolve,500));await r.continue();});
 await cleared.goto('http://127.0.0.1:5173/?world=old-tram-clear-qa');await cleared.waitForFunction(()=>window.__trainQA);
 await cleared.evaluate(async()=>{await window.__trainQA.seed();window.__trainQA.trainManager.clear();});
 await cleared.waitForFunction(()=>window.__trainQA.stats().status==='ready');
 if((await cleared.evaluate(()=>window.__trainQA.stats())).trains.length)throw new Error('Cleared trains reappeared after load');
 if(errors.length)throw new Error(errors.join('\n'));
 const result={initial,curve,night,reversal,resources,measurements,restrictions,failedDownloadRecovered:true,clearDuringLoad:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
