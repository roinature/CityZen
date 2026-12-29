import fs from 'node:fs/promises';import path from 'node:path';
const { chromium } = await import('playwright-core');const S=process.argv[2];
const b=await chromium.launch({channel:'chrome',headless:true});
const boot=async (page,old)=>{
 page.on('pageerror',e=>console.log('ERR',e.message));
 if(old) await page.route('**/__dev_dlc/cyberpunk-2099/models/**',async r=>r.fulfill({body:await fs.readFile(path.join(S,'base2',path.basename(new URL(r.request().url()).pathname))),contentType:'model/gltf-binary'}));
 await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
 const source=await(await fetch('/src/world/FarmModels.ts')).text();
 const t=source.match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1],sh=source.match(/from\\s+"([^"]*shared[^"]*)"/)[1],gl='/@id/three/addons/loaders/GLTFLoader.js';
 const ms=await Promise.all([import(t),import('/src/world/Terrain.ts'),import('/src/world/CityRenderer.ts'),import(sh),import('/src/cart/cultureRegistry.ts'),import('/src/cart/dlcManager.ts'),import('/src/scene/LightingSetup.ts'),import('/src/scene/PostProcessing.ts'),gl?import(gl):{}]);
 window.qa=Object.assign({THREE:ms[0]},...ms.slice(1));`}));
 await page.goto('http://localhost:5199');await page.waitForFunction(()=>window.qa);await page.waitForTimeout(4000);await page.waitForFunction(()=>window.qa);
};
const town=async which=>{
 const page=await b.newPage({viewport:{width:1280,height:720}});await boot(page,which==='old');
 await page.evaluate(async()=>{
  const q=window.qa,{THREE}=q,T=q.BuildingType;
  const list=await(await fetch('/__dev_dlc/manifest.json')).json();
  await new q.DLCManager().mount(list.find(d=>d.id==='dev-cyberpunk-2099'),false);
  const cu=q.listCultures().find(c=>/cyberpunk/.test(c.id));q.setActiveCulture(cu.id);
  const R=new THREE.WebGLRenderer({antialias:true});R.setSize(1280,720);R.shadowMap.enabled=true;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.05;
  const scene=new THREE.Scene(),light=q.setupLighting(scene,R),ter=q.createTerrain(scene);
  const room=new q.CityRoom('qa','QA','qa','QA');room.state.resources.money=1e9;q.applyCultureToCity(room.state,cu);
  for(const z of[26,30,34])for(let x=18;x<=42;x++)room.placeBuilding('qa',{x,z},T.ROAD_STREET);
  let n=0;for(const z of[25,27,29,31,33,35])for(let x=19;x<42;x++){const c=room.state.grid[x][z];if(c.buildingId)continue;
   const o={id:'q'+n,type:[T.ZONE_RESIDENTIAL,T.ZONE_COMMERCIAL,T.ZONE_INDUSTRIAL][x<24?0:x<33?1:2],position:{x,z},developmentLevel:1+n%3,placedAt:0,placedBy:'qa'};n++;room.state.buildings.push(o);c.buildingId=o.id;}
  room.state.buildings=room.state.buildings.map(o=>({...o,construction:undefined}));
  const city=new q.CityRenderer(scene,ter.entranceRoad);ter.onHeightFieldChange(f=>{q.field=f;city.setGround(f);});
  city.syncState({...room.state,buildings:[...room.state.buildings]});city.setLook({...city.look,style:'culture:'+cu.id});
  const post=new q.PostProcessing(R);post.setSize(1280,720);const cam=new THREE.PerspectiveCamera(36,1280/720,.05,3000),C=q.CELL_SIZE;
  q.shot=(from,at,sun,night,cloud)=>{light.setWeather({cloudCover:.6,cloudDarkness:cloud,sunMultiplier:1-cloud*.8,ambientTintR:1,ambientTintG:1,ambientTintB:1,skyDesaturation:cloud,lightningFlash:0});
   light.setSky(new THREE.Vector3(...sun).normalize(),night,0);light.setNight(night>.5);post.setNight(night);
   const y=q.field?.scale>0?q.field.heightAt(at[0]*C,at[2]*C):0;cam.position.set(from[0]*C,from[1]*C+y,from[2]*C);cam.lookAt(at[0]*C,y,at[2]*C);cam.updateMatrixWorld();
   for(let i=0;i<30;i++)city.update(1/30,night>.5);city.prepareDraw(cam);post.render(scene,cam);return R.domElement.toDataURL();};
 });
 const near=[[37,5,40],[31,0,29]],far=[[42,14,47],[30,0,30]],cl=[[.8,.25,.5],.15,.45],ni=[[-.4,-.6,-.5],1,.2];
 for(let i=0;i<5;i++){await page.evaluate(a=>{window.qa.shot(...a)},[...near,...cl]);await page.waitForTimeout(600);}
 const out=[];for(const a of[[...near,...cl],[...far,...cl],[...near,...ni]])out.push(await page.evaluate(a=>window.qa.shot(...a),a));
 await page.close();return out;};
const sheet=async()=>{
 const page=await b.newPage();await boot(page,false);
 const files=(await fs.readdir('dlc/cyberpunk-2099/models')).filter(f=>f.endsWith('.glb'));
 const r=await page.evaluate(async files=>{const q=window.qa,{THREE}=q;if(!q.GLTFLoader)return null;
  const R=new THREE.WebGLRenderer({antialias:true});R.setSize(220,160);R.toneMapping=THREE.ACESFilmicToneMapping;const out=[];
  for(const f of files){const g=(await new q.GLTFLoader().loadAsync('/__dev_dlc/cyberpunk-2099/models/'+f)).scene;const s=new THREE.Scene();s.background=new THREE.Color(0x56664f);s.add(g,new THREE.HemisphereLight(0xffffff,0x667755,1.5));const l=new THREE.DirectionalLight(0xffffff,2);l.position.set(3,6,4);s.add(l);
   const bx=new THREE.Box3().setFromObject(g),c=bx.getCenter(new THREE.Vector3()),z=bx.getSize(new THREE.Vector3()).length();const k=new THREE.PerspectiveCamera(30,220/160,.1,500);k.position.copy(c).add(new THREE.Vector3(.55,1,.75).normalize().multiplyScalar(z*1.9));k.lookAt(c);R.render(s,k);out.push([f,R.domElement.toDataURL()]);}
  return out;},files);await page.close();return r;};
const [o,n,sh]=await Promise.all([town('old'),town('new'),sheet()]);
const p=await b.newPage({viewport:{width:1800,height:900}});
await p.setContent('<body style="margin:0;display:grid;grid-template-columns:900px 900px">'+o.slice(0,2).map((x,i)=>`<img width=900 src="${x}"><img width=900 src="${n[i]}">`).join(''));await p.waitForTimeout(400);await p.screenshot({path:S+'/roof.png',fullPage:true});
if(sh){await p.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat(9,200px);font:11px sans-serif">'+sh.map(([f,x])=>`<div><img width=198 src="${x}"><br>${f}</div>`).join(''));await p.waitForTimeout(400);await p.screenshot({path:S+'/sheet.png',fullPage:true});}else console.log('no loader');
await b.close();
