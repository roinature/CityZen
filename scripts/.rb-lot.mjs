import { chromium } from 'playwright-core';
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true}), p=await b.newPage({viewport:{width:1200,height:800}}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
await p.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
const {CarManager}=await import('/src/world/CarManager.ts'); const m0=await (await fetch('/src/world/CarManager.ts')).text();
const T=await import((await (await fetch('/src/world/explore/PersonAvatar.ts')).text()).match(/from "([^"]*three\\.js[^"]*)"/)[1]); const S=await import(m0.match(/from "([^"]*shared[^"]*)"/)[1]); window.q={CarManager,T,S};`}));
await p.goto('http://localhost:5199'); await p.waitForFunction(()=>window.q,null,{timeout:30000});
await p.evaluate(()=>{const {T,S,CarManager}=q,BT=S.BuildingType; document.body.replaceChildren(); const s=q.scene=new T.Scene(); s.background=new T.Color(0x9daeb8); s.add(new T.HemisphereLight(0xffffff,0x657563,4));
 const buildings=[]; for(let x=2;x<28;x++)buildings.push({id:'r'+x,type:BT.ROAD_STREET,position:{x,z:10},placedBy:'q',placedAt:0}); for(let x=6;x<14;x++)buildings.push({id:BT.PARKING+x+'-9',type:BT.PARKING,position:{x,z:9},placedBy:'q',placedAt:0});
 q.state={buildings,grid:S.createEmptyGrid?.()??[]}; q.m=new CarManager(s); q.m.setMaxCars(0); q.m.setEnabled(false); q.r=new T.WebGLRenderer({antialias:true}); q.r.setSize(1200,800); document.body.append(q.r.domElement); q.c=new T.PerspectiveCamera(35,1.5,.01,200);});
for(let i=0;i<14;i++){await p.evaluate(()=>{for(let i=0;i<60;i++)q.m.update(1/30,q.state)}); await p.waitForTimeout(150)}
console.log(JSON.stringify(await p.evaluate(()=>{const l=q.m.cars.filter(c=>c.ridgeback); const c=l[0]; q.c.position.set(c.x+.35,.24,c.z-.42); q.c.lookAt(c.x,.06,c.z); q.c.updateMatrixWorld(); q.m.prepareDraw(q.c); q.r.render(q.scene,q.c); return {parked:l.length,batched:l.filter(c=>!c.mesh.parent).length}})),errors);
await p.screenshot({path:process.env.OUT+'/parked.png'}); await b.close();
