// Requires the Vite dev server on 5173. See docs/civic-traffic.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=process.env.QA_OUTPUT || '/tmp/cityzen-no-vanish-qa';await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[];
async function instrument(page){
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.addInitScript(()=>{let state=123456789;Math.random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};});
 await page.route('**/src/world/Civic.ts*',async route=>{
  const response=await route.fetch();let source=await response.text();
  source=source.replace(/(function createCivic\([^)]*\) \{)/,'$1\nif(globalThis.__civicBaseline) return null;');
  await route.fulfill({response,body:source});
 });
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+`\nwindow.__civicQA={sceneManager,cityRenderer,carManager,cameraController,
   seed:async()=>{
    const {CityRoom,createEmptyGrid,BuildingType:BT,ZoneDensity,setGridBuilding}=await import('/@fs${root}/shared/src/index.ts');
    const city=new CityRoom('civic-qa','Civic traffic trial','qa','QA').state;city.grid=createEmptyGrid();city.buildings=[];city.clock.speed=0;
    let id=0;const add=(type,x,z,extra={})=>{const b={id:'qa-'+id++,type,position:{x,z},placedBy:'qa',placedAt:0,...extra};city.buildings.push(b);setGridBuilding(city.grid,b);};
    for(let z=14;z<51;z+=6)for(let x=10;x<54;x++)add(BT.ROAD_STREET,x,z);
    for(let x=10;x<54;x+=6)for(let z=15;z<50;z++)if(!city.buildings.some(b=>b.position.x===x&&b.position.z===z))add(BT.ROAD_STREET,x,z);
    for(let z=15;z<50;z++)for(let x=11;x<53;x++){
     if(city.buildings.some(b=>b.position.x===x&&b.position.z===z))continue;
     add(x<25?BT.ZONE_RESIDENTIAL:x<37?BT.ZONE_COMMERCIAL:BT.ZONE_INDUSTRIAL,x,z,{density:ZoneDensity.LOW,developmentLevel:1+((x+z)%2)});
    }
    normalizeGridSlots(city.grid,city.buildings);setSite(undefined,city.grid);cityState=city;
    buildMode.setCityState(city);cityRenderer.syncState(city);cameraController.frameCity(city);resourceBar.update(city.resources,city);utilityLayerEditor.update(city);
    lobby.hide();worldMap.hide();cityLoading.hide();setInCity(true);window.__civicQA.city=city;
    for(let i=0;i<600;i++)carManager.update(1/60,city);
    return {buildings:city.buildings.length,cars:carManager.cars.length};
   },
   fill:()=>{
    carManager.clear();carManager.syncNetwork(cityState,0);carManager.setMaxCars(20);
    const random=Math.random;let rng=987654321;Math.random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return(rng>>>0)/4294967296;};
    for(let i=0;i<1000&&carManager.cars.length<20;i++){
     const car=carManager.spawnCar(carManager.network);if(car){car.age=3;carManager.cars.push(car);}
    }
    Math.random=random;
    if(carManager.cars.length!==20)throw new Error('Could not populate test traffic');
   },
   frame:()=>{
    const car=carManager.cars.find(c=>c.civicColor!==undefined&&c.path.length>5);if(!car)throw new Error('No civic to frame');
    car.s=car.path.length*.5;car.seg=0;carManager.place(car);cameraController.target.set(car.x,0.05,car.z);
    cameraController.targetZoom=1.0;cameraController.pitch=cameraController.targetPitch=1.0;sceneManager.setFrustumSize(1.0);
   },
   stats:()=>({status:carManager.civicStatus,total:carManager.cars.length,civics:carManager.cars.filter(c=>c.mesh.name==='honda-civic-dx').length,
    minis:carManager.cars.filter(c=>c.mesh.name==='mini-countryman-jcw').length,
    cheetahs:carManager.cars.filter(c=>c.mesh.name==='generic-supercar-cheetah').length,
    pickups:carManager.cars.filter(c=>c.mesh.name==='chevrolet-pickup').length,
    selected:carManager.cars.filter(c=>c.civicColor!==undefined).length,memory:{...sceneManager.renderer.info.memory}})
  };`});
 });
}
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});await instrument(page);
 await page.goto('http://127.0.0.1:5173/?world=traffic-lifecycle-qa');await page.waitForFunction(()=>window.__civicQA);
 await page.evaluate(()=>window.__civicQA.seed());await page.waitForFunction(()=>window.__civicQA.stats().status==='ready');
 await page.evaluate(()=>window.__civicQA.fill());await page.waitForTimeout(500);
 const lifecycle=await page.evaluate(()=>{
  const q=window.__civicQA,m=q.carManager,original=[...m.cars],removed=[];let routeChanges=0,maxJump=0,backwardSteps=0,minForwardAlignment=1;
  const remove=m.removeMesh.bind(m);m.removeMesh=car=>{removed.push({id:car.id,x:car.x,z:car.z,scale:car.mesh.scale.x,garage:car.garage});remove(car);};
  for(let i=0;i<120*60;i++) {
   const previous=new Map(m.cars.map(c=>[c,{x:c.x,z:c.z,yaw:c.yaw,path:c.path}]));m.update(1/60,q.city);
   for(const c of m.cars){if(c.mesh.scale.x!==1)throw new Error('Car shrank on road');const p=previous.get(c);if(p){maxJump=Math.max(maxJump,Math.hypot(c.x-p.x,c.z-p.z));if(p.path!==c.path)routeChanges++;
     const dx=c.x-p.x,dz=c.z-p.z,ds=Math.hypot(dx,dz);
     if(ds>.001){const alignment=(dx*Math.cos(p.yaw)-dz*Math.sin(p.yaw))/ds;minForwardAlignment=Math.min(minForwardAlignment,alignment);if(alignment<-.1)backwardSteps++;}}}
  }
  return {initial:original.length,present:m.cars.length,originalsRetained:original.every(c=>m.cars.includes(c)),removed,routeChanges,maxJump,backwardSteps,minForwardAlignment,models:m.cars.map(c=>c.mesh.name)};
 });
 if(lifecycle.removed.length||!lifecycle.originalsRetained||lifecycle.present!==20||lifecycle.routeChanges<1||lifecycle.maxJump>.15||lifecycle.backwardSteps>0)throw new Error('Unexpected traffic lifecycle: '+JSON.stringify(lifecycle));
 await page.screenshot({path:path.join(output,'continuous-traffic.png')});
 const reduced=await page.evaluate(()=>{const q=window.__civicQA,m=q.carManager,before=m.cars.length;m.setMaxCars(0);for(let i=0;i<45*60;i++)m.update(1/60,q.city);return {before,after:m.cars.length,fullSize:m.cars.every(c=>c.mesh.scale.x===1&&c.mesh.visible),retiring:m.cars.filter(c=>c.retiring).length};});
 if(reduced.before!==reduced.after||!reduced.fullSize||reduced.retiring!==reduced.after)throw new Error('Cars vanished when reducing traffic');
 const disconnected=await page.evaluate(()=>{const q=window.__civicQA,m=q.carManager,positions=m.cars.map(c=>({car:c,x:c.x,z:c.z}));q.city.buildings=[];for(let i=0;i<10*60;i++)m.update(1/60,q.city);return {total:m.cars.length,visible:m.cars.every(c=>c.mesh.visible&&c.mesh.scale.x===1),stationary:positions.every(p=>p.x===p.car.x&&p.z===p.car.z)};});
 if(disconnected.total!==20||!disconnected.visible||!disconnected.stationary)throw new Error('Road removal erased cars');
 if(errors.length)throw new Error(errors.join('\n'));
 const result={lifecycle,reduced,disconnected,errors};await fs.writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
