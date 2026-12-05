// Isolated real-game explore-mode checks. Requires Vite on port 5173.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-seahawk-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const errors=[];
async function instrument(page) {
 page.on('pageerror', e => errors.push(e.message));
 await page.route('**/src/main.ts*', async route => {
  const response=await route.fetch();
  await route.fulfill({response, body:await response.text()+`\nwindow.__heliQA={sceneManager,cityRenderer,carManager,cameraController,exploreMode,
   seed:async()=>{
    const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('seahawk-qa','Seahawk flight trial','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'qa-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);};
    for(let z=14;z<51;z+=6)for(let x=10;x<54;x++)add(BT.ROAD_STREET,x,z);
    for(let x=10;x<54;x+=6)for(let z=15;z<50;z++)if(!city.buildings.some(b=>b.position.x===x&&b.position.z===z))add(BT.ROAD_STREET,x,z);
    for(let z=15;z<50;z++)for(let x=11;x<53;x++){
     if(city.buildings.some(b=>b.position.x===x&&b.position.z===z))continue;
     add(x<25?BT.ZONE_RESIDENTIAL:x<37?BT.ZONE_COMMERCIAL:BT.ZONE_INDUSTRIAL,x,z,{density:ZoneDensity.LOW,developmentLevel:1+((x+z)%2)});
    }
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;
    buildMode.setCityState(city);cityRenderer.syncState(city);cameraController.frameCity(city);resourceBar.update(city.resources,city);utilityLayerEditor.update(city);
    lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);window.__heliQA.city=city;
    for(let i=0;i<600;i++)carManager.update(1/60,city);
    return {buildings:city.buildings.length,cars:carManager.cars.length};
   },
   stats:()=>{const t=exploreMode.traveller;return {kind:exploreMode.getKind(),aircraft:t?.aircraft,status:t?.status,imported:!!t?.object.getObjectByName('sh-60b-seahawk'),x:t?.x,y:t?.y,z:t?.z,yaw:t?.yaw,floor:t?.floor,rotor:t?.rotor.rotation.y,tailRotor:t?.tailRotor.rotation.z,view:exploreMode.view,bodyVisible:t?.tilt.visible,memory:{...sceneManager.renderer.info.memory}};}
  };`});
 });
}
async function open(page) {
 await instrument(page);await page.goto('http://127.0.0.1:5173/?world=seahawk-qa');
 await page.waitForFunction(()=>window.__heliQA);await page.evaluate(()=>window.__heliQA.seed());
}
async function ready(page){await page.waitForFunction(()=>window.__heliQA.stats().status==='ready'&&window.__heliQA.stats().imported);}
function assert(ok,message){if(!ok)throw new Error(message);}
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await open(page);
 // Exercise the actual H shortcut and map-picking path.
 await page.waitForTimeout(600);await page.keyboard.press('h');await page.locator('canvas').first().click({position:{x:720,y:500}});
 await ready(page);assert(await page.getByRole('combobox',{name:'Helicopter'}).isVisible(),'Missing aircraft picker');
 const initial=await page.evaluate(()=>window.__heliQA.stats());assert(initial.aircraft==='seahawk','Seahawk is not the default');
 await page.screenshot({path:path.join(output,'chase.png')});
 const before=await page.evaluate(()=>window.__heliQA.stats());
 await page.keyboard.down('w');await page.keyboard.down('Space');await page.keyboard.down('a');await page.waitForTimeout(700);
 await page.keyboard.up('w');await page.keyboard.up('Space');await page.keyboard.up('a');
 const flown=await page.evaluate(()=>window.__heliQA.stats());
 assert(Math.hypot(flown.x-before.x,flown.z-before.z)>.1&&flown.y>before.y&&Math.abs(flown.yaw-before.yaw)>.1,'Flight controls failed');
 assert(flown.rotor!==before.rotor&&flown.tailRotor!==before.tailRotor,'Rotors did not animate');
 await page.keyboard.press('v');const cockpit=await page.evaluate(()=>window.__heliQA.stats());assert(cockpit.view===1&&!cockpit.bodyVisible,'Cockpit is occluded');
 await page.screenshot({path:path.join(output,'cockpit.png')});await page.keyboard.press('v');await page.screenshot({path:path.join(output,'high.png')});
 const switching=await page.evaluate(()=>{
  const q=window.__heliQA,t=q.exploreMode.traveller,s=document.querySelector('select[aria-label="Helicopter"]');
  const before=[t.x,t.y,t.z,t.yaw,t.v];s.value='scout';s.dispatchEvent(new Event('change'));
  return {before,after:[t.x,t.y,t.z,t.yaw,t.v],status:t.status,imported:!!t.object.getObjectByName('sh-60b-seahawk')};
 });
 assert(JSON.stringify(switching.before)===JSON.stringify(switching.after)&&switching.status==='ready'&&!switching.imported,'Aircraft swap reset flight state');
 await page.getByRole('combobox',{name:'Helicopter'}).selectOption('seahawk');await ready(page);
 const landing=await page.evaluate(()=>{const q=window.__heliQA,t=q.exploreMode.traveller;t.vx=t.vz=t.turn=0;
  q.exploreMode.keys.shift=true;for(let i=0;i<900;i++)q.exploreMode.update(1/60,q.city);q.exploreMode.keys.shift=false;
  return {y:t.y,floor:t.floor};});assert(Math.abs(landing.y-landing.floor)<.001,'Landing did not stop at the surface');
 await page.evaluate(()=>{const q=window.__heliQA;q.exploreMode.stop();q.exploreMode.start('fly',q.city,{x:32,z:32});});await ready(page);await page.waitForTimeout(300);
 const resources=await page.evaluate(async()=>{
  const q=window.__heliQA,before={...q.sceneManager.renderer.info.memory};
  for(let i=0;i<10;i++){q.exploreMode.stop();q.exploreMode.start('fly',q.city,{x:32,z:32});await new Promise(requestAnimationFrame);}
  return {before,after:{...q.sceneManager.renderer.info.memory}};
 });assert(JSON.stringify(resources.before)===JSON.stringify(resources.after),'Flight resources grew across restarts');
 const measurements=[];
 for(const aircraft of ['scout','seahawk']) {
  await page.getByRole('combobox',{name:'Helicopter'}).selectOption(aircraft);await page.waitForFunction(()=>window.__heliQA.stats().status==='ready');
  measurements.push({aircraft,...await page.evaluate(async()=>{const q=window.__heliQA,r=q.sceneManager.renderer;r.info.autoReset=false;r.info.reset();q.sceneManager.render();const draws=r.info.render.calls,triangles=r.info.render.triangles;r.info.autoReset=true;
   const frames=[];let last=performance.now();await new Promise(resolve=>{const frame=t=>{frames.push(t-last);last=t;if(frames.length<120)requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});frames.shift();frames.sort((a,b)=>a-b);return {draws,triangles,medianFrameMs:frames[Math.floor(frames.length/2)],p95FrameMs:frames[Math.floor(frames.length*.95)]};})});
 }
 // A failed model can retry, and exiting during a held request cannot resurrect it.
 const failed=await browser.newPage();await instrument(failed);await failed.route('**/models/seahawk/seahawk.glb',r=>r.abort());
 await failed.goto('http://127.0.0.1:5173/?world=seahawk-failure-qa');await failed.waitForFunction(()=>window.__heliQA);await failed.evaluate(async()=>{const q=window.__heliQA;await q.seed();q.exploreMode.start('fly',q.city,{x:32,z:32});});
 await failed.waitForFunction(()=>window.__heliQA.stats().status==='failed');await failed.unroute('**/models/seahawk/seahawk.glb');
 await failed.getByRole('combobox',{name:'Helicopter'}).selectOption('scout');await failed.getByRole('combobox',{name:'Helicopter'}).selectOption('seahawk');await ready(failed);
 const pending=await browser.newPage();await instrument(pending);let release;const gate=new Promise(resolve=>release=resolve);let requested=false;
 await pending.route('**/models/seahawk/seahawk.glb',async r=>{requested=true;await gate;await r.continue();});
 await pending.goto('http://127.0.0.1:5173/?world=seahawk-pending-qa');await pending.waitForFunction(()=>window.__heliQA);await pending.evaluate(async()=>{const q=window.__heliQA;await q.seed();q.exploreMode.start('fly',q.city,{x:32,z:32});});
 while(!requested)await new Promise(resolve=>setTimeout(resolve,20));
 await pending.evaluate(()=>{const q=window.__heliQA;window.__oldTraveller=q.exploreMode.traveller;q.exploreMode.stop();});release();await pending.waitForResponse(r=>r.url().includes('/models/seahawk/seahawk.glb'));await pending.waitForTimeout(200);
 assert(await pending.evaluate(()=>!window.__heliQA.exploreMode.isActive()&&!window.__oldTraveller.object.getObjectByName('sh-60b-seahawk')),'Disposed helicopter was resurrected');
 // Selector stays out of other modes and fits a touch-sized viewport.
 await page.setViewportSize({width:390,height:844});const rect=await page.getByRole('combobox',{name:'Helicopter'}).boundingBox();assert(rect&&rect.x>=0&&rect.x+rect.width<=390,'Aircraft picker overflows');
 await page.evaluate(()=>{const q=window.__heliQA;q.exploreMode.start('walk',q.city,{x:32,z:32});});assert(!await page.getByRole('combobox',{name:'Helicopter'}).isVisible(),'Picker leaked into walking mode');
 assert(!errors.length,errors.join('\n'));
 const result={initial,flown,cockpit,switching,landing,resources,measurements,downloadRetry:true,stopDuringLoad:true,selectorFitsMobile:true,errors};
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
