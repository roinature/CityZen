// Run against the Vite dev server; see docs/nvidia-assets.md for setup.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-nvidia-qa';
import fs from 'node:fs/promises';
await fs.mkdir(output,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
const errors=[]; page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
page.on('console',m=>{if(m.type()==='error'||m.type()==='warning') console.log(m.type(),m.text().slice(0,250));});
const instrument = async target => target.route('**/src/main.ts*',async route=>{
 const response=await route.fetch(); const source=await response.text();
 await route.fulfill({response,body:source+`\nwindow.__qa={sceneManager,cityRenderer,cameraController,lighting,carManager,seed:async()=>{
 const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
 const city=new CityRoom('nvidia-qa','NVIDIA asset trial','qa','QA').state;
 city.grid=createEmptyGrid(); city.buildings=[]; city.clock.speed=0;
 let id=0;
 const add=(type,x,z,extra={})=>{const b={id:'qa-'+id++,cityId:city.id,type,position:{x,z},placedBy:'qa',placedAt:0,...extra}; city.buildings.push(b);setGridBuilding(city.grid,b);};
 for(let z=14;z<51;z+=6)for(let x=10;x<54;x++)add(BT.ROAD_STREET,x,z);
 for(let x=10;x<54;x+=6)for(let z=15;z<50;z++)if(!city.buildings.some(b=>b.position.x===x&&b.position.z===z))add(BT.ROAD_STREET,x,z);
 for(let z=15;z<50;z++)for(let x=11;x<53;x++){
 if(city.buildings.some(b=>b.position.x===x&&b.position.z===z))continue;
 const type=x<25?BT.ZONE_RESIDENTIAL:x<37?BT.ZONE_COMMERCIAL:BT.ZONE_INDUSTRIAL;
 add(type,x,z,{density:ZoneDensity.LOW,developmentLevel:1+((x+z)%2),developmentProgress:1});
 }
 normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;
 buildMode.setCityState(city);cityRenderer.syncState(city);cameraController.frameCity(city);
 resourceBar.update(city.resources,city);utilityLayerEditor.update(city);lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);
 return {buildings:city.buildings.length};
 },baseline:(enabled)=>{cityRenderer.furniture.useNvidiaProps=!enabled;cityRenderer.surfaceKey='';cityRenderer.syncState(cityState);},
 close:()=>{cameraController.target.set(45.5,0,20.8);cameraController.targetZoom=2.2;sceneManager.setFrustumSize(2.2);},
 stats:()=>{let meshes=[];cityRenderer.furniture.group.traverse(o=>{if(o.isInstancedMesh&&o.name.startsWith('nvidia-'))meshes.push({name:o.name,count:o.count,triangles:o.geometry.index.count/3});});return {meshes,memory:{...sceneManager.renderer.info.memory}};}};`});
});
await instrument(page);
await page.goto('http://127.0.0.1:5173/?world=nvidia-qa'); await page.waitForFunction(()=>window.__qa);
console.log('seed',await page.evaluate(()=>window.__qa.seed()));
await page.waitForFunction(()=>window.__qa.stats().meshes.length===3);
await page.waitForTimeout(1800);
console.log('stats',await page.evaluate(()=>window.__qa.stats()));
await page.screenshot({path:path.join(output,'city.png')});
for(const kind of ['storage-crate','wood-pallet','litter-bin']){
 await page.evaluate(async kind=>{
  const q=window.__qa, THREE=await import('/node_modules/.vite/deps/three.js');
  const mesh=q.cityRenderer.furniture.nvidia.group.children.find(m=>m.name==='nvidia-'+kind);
  const mat=new THREE.Matrix4();mesh.getMatrixAt(Math.floor(mesh.count/2),mat);
  q.cameraController.target.setFromMatrixPosition(mat);q.cameraController.targetZoom=kind==='litter-bin'?0.35:0.7;
  q.cameraController.pitch=q.cameraController.targetPitch=0.7;
  q.sceneManager.setFrustumSize(q.cameraController.targetZoom);
 },kind);
 await page.waitForTimeout(600);await page.screenshot({path:path.join(output,kind+'.png')});
}
await page.evaluate(()=>{window.__qa.cameraController.frameCity(window.__qa.cityRenderer.state);});
await page.waitForTimeout(1000);
async function measure(baseline){
 await page.evaluate(b=>window.__qa.baseline(b),baseline);await page.waitForTimeout(1000);
 return await page.evaluate(async()=>{
 const q=window.__qa,r=q.sceneManager.renderer;
 // Measure total draw calls across all postprocessing passes for one rendered frame.
 r.info.autoReset=false;r.info.reset();q.sceneManager.render();const calls=r.info.render.calls,triangles=r.info.render.triangles;r.info.autoReset=true;
 const frames=[];let previous=performance.now();
 await new Promise(resolve=>{const tick=t=>{frames.push(t-previous);previous=t;if(frames.length<180)requestAnimationFrame(tick);else resolve();};requestAnimationFrame(tick);});
 frames.shift();frames.sort((a,b)=>a-b);
 return {calls,triangles,medianFrameMs:frames[Math.floor(frames.length/2)],p95FrameMs:frames[Math.floor(frames.length*.95)],...q.stats()};
 });
}
const measurements=[];
for(const baseline of [true,false,true,false])measurements.push({baseline,...await measure(baseline)});
const lifecycle=await page.evaluate(async()=>{
 const q=window.__qa;
 const {NvidiaProps}=await import('/src/world/NvidiaProps.ts');
 const cleared=new NvidiaProps(()=>{});
 cleared.rebuild([{x:1,z:1,fx:0,fz:1}],[],[]);cleared.clear();
 await new Promise(r=>setTimeout(r,50));
 if(cleared.group.children.length)throw new Error('Cleared layout reappeared after async load');
 const before=q.stats();
 for(let i=0;i<12;i++){
  q.baseline(false);await new Promise(requestAnimationFrame);
 }
 const after=q.stats();
 if(JSON.stringify(before.memory)!==JSON.stringify(after.memory))throw new Error('Resources grew across rebuilds');
 return {clearDuringLoad:true,rebuilds:12,before:before.memory,after:after.memory};
});
const failurePage=await browser.newPage({viewport:{width:1000,height:700}});
await instrument(failurePage);
await failurePage.route('**/models/nvidia/*.glb',r=>r.abort());
await failurePage.goto('http://127.0.0.1:5173/?world=nvidia-qa-fallback');
await failurePage.waitForFunction(()=>window.__qa);await failurePage.evaluate(()=>window.__qa.seed());
await failurePage.waitForTimeout(1500);
const fallback=await failurePage.evaluate(()=>{
 const f=window.__qa.cityRenderer.furniture;
 return {models:window.__qa.stats().meshes.length,proceduralBins:f.group.children.filter(c=>c.name==='procedural-litter-bin'&&c.visible).length};
});
if(fallback.models!==0||fallback.proceduralBins!==2)throw new Error('Asset failure did not retain bins');
await failurePage.unroute('**/models/nvidia/*.glb');
await failurePage.evaluate(()=>window.__qa.baseline(false));
await failurePage.waitForFunction(()=>window.__qa.stats().meshes.length===3);
fallback.retryRecovered=true;
if(errors.length)throw new Error(errors.join('\n'));
const result={measurements,lifecycle,fallback,errors};
console.log(JSON.stringify(result,null,2));
await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));
await browser.close();
