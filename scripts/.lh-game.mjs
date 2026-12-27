import fs from 'node:fs/promises'; import { chromium } from 'playwright-core';
const out=process.argv[2]; await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await b.newPage({viewport:{width:1300,height:850}}); page.on('pageerror',e=>console.log('ERR',e.message));
await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
const K=await import('/src/world/KawasakiNinja.ts'); const {CarLights}=await import('/src/world/CarLights.ts'); const {advanceVehicleWheels}=await import('/src/world/VehicleWheels.ts');
const source = await (await fetch('/src/world/explore/PersonAvatar.ts')).text();
const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
await Promise.all([K.loadLonghaul(),K.loadRidgeback()]);
const sh=()=>{const m=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial());m.visible=false;return m;};
const a=K.createLonghaul(sh), r2=K.createRidgeback(sh), p=K.createLonghaul(sh,{riderless:true,onStand:true});
r2.position.z=-.25; p.position.z=.25;
document.body.replaceChildren(); const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); r.setSize(1300,850); document.body.append(r.domElement);
const s=new T.Scene(); s.background=new T.Color(0x9daeb8); s.add(new T.HemisphereLight(0xffffff,0x657563,3)); const l=new T.DirectionalLight(0xffffff,3); l.position.set(1,2,3); s.add(l); s.add(a);
const c=new T.PerspectiveCamera(30,1300/850,.001,50); const L=new CarLights(s); CarLights.dayHeadlights=true;
window.shot=(p,t,lit,st=0)=>{a.userData.updateVehicleMotion(.01,st,1/60); advanceVehicleWheels(a,.01,st,1/60); for(const m of [a,r2]){} s.updateMatrixWorld(true); L.begin?.(); if(lit){L.add(a,{brake:true,left:true,right:true},true);} L.end?.(); c.position.set(...p);c.lookAt(...t);r.render(s,c);};
window.has=()=>!!a.getObjectByName('explore-person')?.children.length; window.ready=1;`}));
await page.goto('http://localhost:5173'); await page.waitForFunction(()=>window.ready&&window.has(),null,{timeout:40000}); await page.waitForTimeout(500);
const V={r_side:[[0,.11,.42],[0,.07,0],false],r_tq:[[-.12,.2,.38],[0,.07,0],false],r_trio:[[.75,.3,.45],[0,.05,0],false],l_front:[[.45,.12,.08],[0,.06,0],true],l_rear:[[-.42,.13,.09],[0,.05,0],true]};
// hide neighbours for the close shots by leaving them out of frame
for(const [n,a] of Object.entries(V)){await page.evaluate(a=>window.shot(...a),a);await page.waitForTimeout(350);await page.evaluate(a=>window.shot(...a),a);await page.screenshot({path:out+'/'+n+'.png'});}
await b.close();
