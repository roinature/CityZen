// Isolated harness: does not load the game or touch player saves.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
 const [{RenderPeople}, {StreetFurniture}, {CITY_STYLES}, roads, {ModelGallery}] = await Promise.all([
 import('/src/world/RenderPeople.ts'),
 import('/src/world/StreetFurniture.ts'), import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'), import('/src/ui/ModelGallery.ts')]);
 window.qa = { RenderPeople, StreetFurniture, CITY_STYLES, roads, ModelGallery };
` }));
try {
 await page.route('**/models/renderpeople/*.glb', r => r.abort());
 await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
 await page.waitForFunction(() => window.qa);
 await page.evaluate(() => {
  const q=window.qa;
  const lot=(type,x,z)=>({id:type+x+z,type,position:{x,z},placedBy:'qa',placedAt:0});
  q.lots=Array.from({length:20},(_,x)=>[lot('road_street',x+1,5),lot('park',x+1,4),lot('park',x+1,6)]).flat();
  q.furniture=new q.StreetFurniture(false);
  q.rebuild=()=>q.furniture.rebuild(q.lots,q.roads.indexRoads(q.lots),30,q.CITY_STYLES.classic,false);
  q.rebuild();
 });
 await page.waitForFunction(() => !window.qa.furniture.people.loading);
 assert.ok(await page.evaluate(() => window.qa.furniture.group.children.filter(c=>c.name==='procedural-pedestrian').every(c=>c.visible)), 'Fallback remains on failed load');
 await page.unroute('**/models/renderpeople/*.glb');
 let release;
 const held=new Promise(r=>release=r);
 await page.route('**/models/renderpeople/*.glb', async r=>{await held;await r.continue();});
 await page.evaluate(()=>{window.qa.rebuild();window.qa.furniture.clear();});
 release();
 await page.waitForFunction(()=>!window.qa.furniture.people.loading);
 assert.equal(await page.evaluate(()=>window.qa.furniture.people.group.children.length),0,'No stale crowd after clear during load');
 await page.evaluate(()=>window.qa.rebuild());
 const results=await page.evaluate(()=>{
  const q=window.qa;
  const meshes=q.furniture.people.group.children;
  const before=meshes.map(m=>Array.from(m.geometry.attributes.position.array));
  q.furniture.update(.3);
  return {
   batches:meshes.length,citizens:meshes.reduce((n,m)=>n+m.count,0),
   fallbackCount:q.furniture.group.children.find(c=>c.name==='procedural-pedestrian').count,
   fallbackHidden:q.furniture.group.children.filter(c=>c.name==='procedural-pedestrian').every(c=>!c.visible),
   variants:[...new Set(meshes.map(m=>m.name.split('-')[1]))],
   animated:meshes.every((m,j)=>m.geometry.attributes.position.array.some((v,i)=>Math.abs(v-before[j][i])>1e-5)),
   finite:meshes.every(m=>Array.from(m.geometry.attributes.position.array).every(Number.isFinite)&&Array.from(m.instanceMatrix.array).every(Number.isFinite))
  };
 });
 assert.ok(results.batches>0&&results.batches<=12);
 assert.equal(results.citizens,results.fallbackCount);
 assert.ok(results.fallbackHidden&&results.animated&&results.finite);
 assert.equal(results.variants.length,3);
 // Exercise a large crowd: batch and animation work must not grow with its population.
 await page.evaluate(()=>{
  const q=window.qa;
  q.crowd=new q.RenderPeople(()=>{});
  q.crowd.rebuild(Array.from({length:2000},(_,i)=>({x:i%50,z:Math.floor(i/50),fx:0,fz:1,roll:(i*.61803398875)%1})));
  return true;
 });
 await page.waitForFunction(()=>window.qa.crowd.group.children.length===12);
 const budget=await page.evaluate(()=>{
  const q=window.qa;const start=performance.now();for(let i=0;i<60;i++)q.crowd.update(1/15);
  const ms=(performance.now()-start)/60;
  q.crowd.clear();
  return {averageAnimationMs:ms,cleared:q.crowd.group.children.length===0};
 });
 assert.ok(budget.cleared);
 const output=process.env.QA_OUTPUT||'/tmp/cityzen-renderpeople-qa';await fs.mkdir(output,{recursive:true});
 await page.evaluate(async()=>{
  const q=window.qa;
  const source=await (await fetch('/src/world/RenderPeople.ts')).text();
  const threeUrl=source.match(/from "([^"]*three\.js[^"]*)"/)[1];
  const T=await import(threeUrl);
  q.preview=new q.RenderPeople(()=>{});
  q.preview.rebuild(Array.from({length:12},(_,i)=>({x:(i%6)*.19,z:Math.floor(i/6)*.22,fx:0,fz:1,roll:(i+.5)/12})));
  q.renderer=new T.WebGLRenderer({antialias:true});q.renderer.setSize(1280,900);
  q.scene=new T.Scene();q.scene.background=new T.Color(0x253443);
  q.scene.add(q.preview.group,new T.HemisphereLight(0xffffff,0x556677,3));
  const light=new T.DirectionalLight(0xfff0de,3);light.position.set(1,3,2);q.scene.add(light);
  q.camera=new T.PerspectiveCamera(35,1280/900,.001,100);q.camera.position.set(.6,.6,1.4);q.camera.lookAt(.46,.08,.1);
  document.body.replaceChildren(q.renderer.domElement);
 });
 await page.waitForFunction(()=>window.qa.preview.group.children.length>0);
 const render=await page.evaluate(()=>{const q=window.qa;q.preview.update(.4);q.renderer.render(q.scene,q.camera);return q.renderer.info.render;});
 assert.ok(render.triangles>20000,'Instanced citizens render actual textured geometry');
 await page.screenshot({path:output+'/crowd.png'});
 await page.evaluate(()=>{
  const q=window.qa;
  q.preview.clear();q.renderer.dispose();document.body.replaceChildren();
  q.gallery=new q.ModelGallery(document.body,()=>{});q.gallery.show();
 });
 await page.locator('[data-model-id="renderpeople/nathan"]').click();
 await page.waitForFunction(()=>window.qa.gallery.model&&window.qa.gallery.mixer);
 await page.evaluate(()=>window.qa.gallery.update(.25));
 await page.screenshot({path:output+'/nathan.png'});
 await page.locator('[data-model-id="renderpeople/sophia"]').click();
 await page.waitForFunction(()=>window.qa.gallery.model&&window.qa.gallery.mixer);
 await page.evaluate(()=>window.qa.gallery.update(.25));
 await page.screenshot({path:output+'/sophia.png'});
 await page.locator('[data-model-id="renderpeople/manuel"]').click();
 await page.waitForFunction(()=>window.qa.gallery.model&&window.qa.gallery.mixer);
 await page.evaluate(()=>window.qa.gallery.update(.25));
 await page.screenshot({path:output+'/manuel.png'});
 await page.evaluate(()=>{window.qa.gallery.hide();window.qa.furniture.clear();});
 assert.deepEqual(errors,[]);
 const summary={...results,...budget,loadFailureFallback:true,clearDuringLoad:true,gallery:true,renderedTriangles:render.triangles,errors};
 await fs.writeFile(output+'/results.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
} finally {await browser.close();}
