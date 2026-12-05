// Real Vite modules in an isolated browser profile; no user save data is loaded.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-imported-fleet-qa';
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[];
async function setup(page) {
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+`\nwindow.__fleetQA={
   manager:trainManager,
   seed:async(kind,id,wired=true)=>{
    const {CityRoom,createEmptyGrid,BuildingType:B,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('fleet-qa','Fleet QA','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    const add=(type,x,z,extra={})=>{const b={id:'fleet-'+city.buildings.length,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);return b;};
    add(B.RAIL_DEPOT,12,20,{orientation:'EW'});add(B.RAIL_DEPOT,36,36,{orientation:'NS'});
    for(let x=14;x<=36;x++)add(wired?B.RAIL_ELECTRIFIED:B.RAIL_TRACK,x,20);
    for(let z=21;z<36;z++)add(wired?B.RAIL_ELECTRIFIED:B.RAIL_TRACK,36,z);
    const m=trainManager;m.clear();m.nextId=id;m.setMaxTrains(0);m.syncNetwork(city);
    const end=s=>({tile:s.centerTile,buildingId:s.buildingId,type:s.type,inDir:null});
    const t=m.launch(kind,m.network,end(m.network.stops[0]),end(m.network.stops[1]));
    if(t)m.trains.push(t);window.__fleetQA.city=city;
    return window.__fleetQA.stats();
   },
   stats:()=>({trains:trainManager.trains.map(t=>({kind:t.kind,model:t.commuterModel,s:t.s,age:t.age,leaving:t.leaving,
    cars:t.cars.map(c=>{let meshes=0;c.mesh.traverse(n=>{if(n.isMesh)meshes++;});return {name:c.mesh.name,meshes};})})),
    statuses:[trainManager.modelStatus,trainManager.glinkStatus,trainManager.oldTramStatus,trainManager.class47Status]}),
   advance:()=>{for(let i=0;i<180;i++)trainManager.update(1/60,window.__fleetQA.city);return window.__fleetQA.stats();}
  };`});
 });
 await page.goto('http://127.0.0.1:5173/?world=imported-fleet-qa');
 await page.waitForFunction(()=>window.__fleetQA);
}
try {
 const page=await browser.newPage();await setup(page);
 let release;const gate=new Promise(resolve=>release=resolve);
 await page.route('**/models/**/*.glb',async route=>{await gate;await route.continue();});
 const pending=await page.evaluate(()=>window.__fleetQA.seed('freight',4));
 if(pending.trains.length!==1||pending.trains[0].cars.some(c=>c.meshes!==0))throw new Error('Loading showed substitute geometry');
 const waiting=await page.evaluate(()=>window.__fleetQA.advance());
 if(waiting.trains[0].s!==pending.trains[0].s||waiting.trains[0].age!==0)throw new Error('Train moved or became boardable without a model');
 release();await page.unroute('**/models/**/*.glb');
 await page.waitForFunction(()=>window.__fleetQA.stats().statuses[3]==='ready');
 const fleet=[];
 for(const [kind,id,model,count,wired] of [
  ['commuter',1,'transperth',2,true],['commuter',2,'glink',7,true],
  ['commuter',3,'old-tram',1,true],['commuter',4,'class47',4,true],
  ['express',1,'class47',4,false],['freight',1,'class47',4,false],
  ['commuter',2,'transperth',2,false],['commuter',3,'transperth',2,false],
 ]) {
  await page.evaluate(([kind,id,wired])=>window.__fleetQA.seed(kind,id,wired),[kind,id,wired]);
  await page.waitForFunction(()=>window.__fleetQA.stats().trains[0]?.cars.every(c=>c.meshes>0));
  const result=await page.evaluate(()=>window.__fleetQA.stats());const t=result.trains[0];
  if(t.kind!==kind||t.model!==model||t.cars.length!==count||t.cars.some(c=>!c.meshes||c.name==='train-model-loading'))throw new Error('Unexpected fleet formation: '+JSON.stringify(t));
  fleet.push({wired,...t});
 }
 const failed=await browser.newPage();await setup(failed);
 await failed.route('**/models/class47/*.glb',r=>r.abort());
 await failed.evaluate(()=>window.__fleetQA.seed('express',1,false));
 await failed.waitForFunction(()=>window.__fleetQA.stats().statuses[3]==='failed');
 const failure=await failed.evaluate(()=>window.__fleetQA.advance());
 if(failure.trains.length)throw new Error('Failed model retained an invisible service');
 const blocked=await failed.evaluate(()=>{const q=window.__fleetQA,m=q.manager,n=m.network,s=n.stops;const end=s=>({tile:s.centerTile,buildingId:s.buildingId,type:s.type,inDir:null});return !!m.launch('freight',n,end(s[0]),end(s[1]));});
 if(blocked)throw new Error('Failed model spawned another invisible service');
 await failed.unroute('**/models/class47/*.glb');await failed.evaluate(()=>window.__fleetQA.seed('freight',1,false));
 await failed.waitForFunction(()=>window.__fleetQA.stats().trains[0]?.cars.every(c=>c.meshes>0));
 if(errors.length)throw new Error(errors.join('\n'));
 const result={loadingHasNoGeometry:true,loadingHoldsDeparture:true,fleet,failureRemovesService:true,failurePreventsRespawn:true,retryLoadsImportedStock:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
