import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
 const {WalkTraveller}=await import('/src/world/explore/WalkTraveller.ts');
 window.qa={WalkTraveller};
`}));
try {
 await page.route('**/models/renderpeople/nathan.glb',r=>r.abort());
 await page.goto(process.env.QA_URL||'http://127.0.0.1:5173');await page.waitForFunction(()=>window.qa);
 await page.evaluate(()=>{
  const q=window.qa;q.failed=new q.WalkTraveller();
  q.world={size:100,surfaceAt:()=> 'sidewalk',onSidewalk:()=>true,groundY:()=>.06,
   obstacles:{hits:()=>false,entranceNear:()=>null,entrances:[]},traffic:{nearestRideable:()=>null,getCars:()=>[],setPlayer(){}},boats:{nearestRideable:()=>null}};
  q.idle={forward:false,back:false,left:false,right:false,action:false,shift:false,use:false,lookX:0,lookY:0};
 });
 await page.waitForTimeout(300);
 assert.ok(await page.evaluate(()=>window.qa.failed.fallback.visible&&!window.qa.failed.nathan.mixer),'Failed load keeps fallback');
 await page.evaluate(()=>window.qa.failed.dispose());
 await page.unroute('**/models/renderpeople/nathan.glb');
 let release;const held=new Promise(r=>release=r);
 await page.route('**/models/renderpeople/nathan.glb',async r=>{await held;await r.continue();});
 await page.evaluate(async()=>{
  const q=window.qa;
  const source=await(await fetch('/src/world/explore/NathanWalker.ts')).text();
  q.T=await import(source.match(/from "([^"]*three\.js[^"]*)"/)[1]);
  q.scene=new q.T.Scene();
  q.abandoned=new q.WalkTraveller();q.abandoned.dispose();
  q.walker=new q.WalkTraveller();q.walker.setView(1);
  q.walker.place(q.world,30,40,true);q.walker.yaw=1.1;
  q.walker.update(1/60,q.idle,q.world);
  q.scene.add(q.walker.object);q.scene.updateMatrixWorld(true);
 });
 release();
 await page.waitForFunction(()=>window.qa.walker.nathan.mixer);
 const loaded=await page.evaluate(()=>{
  const q=window.qa,t=q.walker;
  const ready={fallbackHidden:!t.fallback.visible,firstPersonHidden:!t.figure.visible,abandonedEmpty:q.abandoned.nathan.group.children.length===0};
  q.scene.updateMatrixWorld(true);
  const bounds=new q.T.Box3().setFromObject(t.nathan.group,true);
  const centre=bounds.getCenter(new q.T.Vector3());
  const playerOffset=Math.hypot(centre.x-t.x,centre.z-t.z);
  const groundedError=Math.abs(bounds.min.y-t.object.position.y);
  t.setView(0);return {...ready,playerOffset,groundedError,modelHeight:bounds.max.y-bounds.min.y,modelScale:t.nathan.group.children[0].scale.x,strideDistance:t.nathan.strideDistance};
 });
 assert.ok(loaded.fallbackHidden&&loaded.firstPersonHidden&&loaded.abandonedEmpty);
 assert.ok(loaded.playerOffset<.03,`Nathan should stay at the player after delayed loading, offset=${loaded.playerOffset}`);
 assert.ok(loaded.groundedError<.005,'Nathan stands on the player ground height');
 assert.ok(Math.abs(loaded.modelHeight-.1562)<.005,`Player matches the adjusted adult height: ${loaded.modelHeight}`);
 await page.evaluate(async()=>{
  const q=window.qa;const {RenderPeople}=await import('/src/world/RenderPeople.ts');
  q.npcs=new RenderPeople(()=>{});q.npcs.rebuild([{x:0,z:0,fx:1,fz:0,roll:0},{x:.2,z:0,fx:1,fz:0,roll:.42}]);
 });
 await page.waitForFunction(()=>window.qa.npcs.group.children.length>0);
 const comparison=await page.evaluate(()=>{
  const q=window.qa;
  const mesh=q.npcs.group.children[0],matrix=new q.T.Matrix4();mesh.getMatrixAt(0,matrix);
  const npc=new q.T.Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position')).applyMatrix4(matrix).getSize(new q.T.Vector3()).y;
  const player=new q.T.Box3().setFromObject(q.walker.nathan.group,true).getSize(new q.T.Vector3()).y;
  const tallNpcHeight=Math.max(...q.npcs.group.children.map(m=>{
   const mat=new q.T.Matrix4();m.getMatrixAt(0,mat);
   return new q.T.Box3().setFromBufferAttribute(m.geometry.getAttribute('position')).applyMatrix4(mat).getSize(new q.T.Vector3()).y;
  }));
  q.npcs.clear();return {npcBaselineHeight:npc/.9,playerHeight:player,tallNpcHeight};
 });
 assert.ok(Math.abs(comparison.playerHeight-comparison.npcBaselineHeight*1.1)<.003,'Nathan is 10% above the NPC baseline');
 assert.ok(Math.abs(comparison.playerHeight-comparison.tallNpcHeight)<.005,'Nathan fits beside taller NPCs');
 const movement=await page.evaluate(()=>{
  const q=window.qa,t=q.walker,dt=1/120;
  function travel(input,seconds){let moved=0,phase=0;for(let i=0;i<seconds/dt;i++){
   const x=t.x,z=t.z;t.update(dt,{...q.idle,...input},q.world);
   moved+=Math.hypot(t.x-x,t.z-z);phase+=t.nathan.walk.getEffectiveTimeScale()*dt;
  }return {moved,phase,ratio:Math.abs(phase)/moved};}
  const walk=travel({forward:true},1),run=travel({forward:true,shift:true},1),reverse=travel({back:true},1.5);
  travel({},1);const stopped={weight:t.nathan.weight,scale:t.nathan.walk.getEffectiveTimeScale()};
  q.world.obstacles.hits=()=>true;
  const blocked=travel({forward:true},.5);q.world.obstacles.hits=()=>false;
  t.update(dt,{...q.idle,forward:true,action:true},q.world);
  const jump={airborne:t.airborne,scale:t.nathan.walk.getEffectiveTimeScale()};
  for(let i=0;i<120;i++)t.update(dt,q.idle,q.world);
  const landed=!t.airborne;
  const root=t.nathan.mixer.getRoot().getObjectByName('rp_nathan_animated_003_walking_root');
  const rootStart=root.position.clone();travel({forward:true},3);const rootDrift=root.position.distanceTo(rootStart);
  return {walk,run,reverse,stopped,blocked,jump,landed,rootDrift};
 });
 assert.ok(movement.run.moved>movement.walk.moved*2);
 assert.ok(Math.abs(movement.walk.ratio-movement.run.ratio)<1e-6,'Distance-to-phase ratio stays constant');
 assert.ok(movement.reverse.phase<0,'Backward walking reverses playback');
 assert.equal(movement.stopped.scale,0);assert.ok(movement.stopped.weight<.001);
 assert.equal(movement.blocked.moved,0);assert.equal(movement.blocked.phase,0);
 assert.ok(movement.jump.airborne&&movement.jump.scale===0&&movement.landed);
 assert.ok(movement.rootDrift<1e-3,'Root travel is removed');
 await page.evaluate(async()=>{
  const q=window.qa;
  const source=await(await fetch('/src/world/explore/NathanWalker.ts')).text();
  const T=await import(source.match(/from "([^"]*three\.js[^"]*)"/)[1]);
  q.renderer=new T.WebGLRenderer({antialias:true});q.renderer.setSize(1280,900);
  q.renderer.outputColorSpace=T.SRGBColorSpace;
  q.scene=new T.Scene();q.scene.background=new T.Color(0x253443);
  q.scene.add(q.walker.object,new T.HemisphereLight(0xffffff,0x667788,3));
  const sun=new T.DirectionalLight(0xffeedd,3);sun.position.set(1,3,2);q.scene.add(sun);
  q.walker.setView(0);q.walker.place(q.world,5,5,true);
  q.walker.update(.1,{...q.idle,forward:true},q.world);
  q.camera=new T.PerspectiveCamera(40,1280/900,.03,3000);
  const shot={position:new T.Vector3(),look:new T.Vector3(),rigid:false};
  q.walker.shot(0,shot);q.camera.position.copy(shot.position);q.camera.lookAt(shot.look);
  q.scene.updateMatrixWorld(true);q.camera.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(q.walker.nathan.group,true);
  const centre=bounds.getCenter(new T.Vector3()).project(q.camera);
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
   const p=new T.Vector3(x,y,z).project(q.camera);
   if(Math.abs(p.x)>.98||Math.abs(p.y)>.98)throw new Error('Behind camera clips Nathan');
  }
  if(Math.abs(centre.x)>1||Math.abs(centre.y)>1||centre.z>1||centre.z< -1)throw new Error('Nathan is outside the actual Behind camera');
  document.body.replaceChildren(q.renderer.domElement);q.renderer.render(q.scene,q.camera);
 });
 const output=process.env.QA_OUTPUT||'/tmp/cityzen-nathan-walk-qa';await fs.mkdir(output,{recursive:true});
 await page.screenshot({path:output+'/nathan.png'});
 await page.evaluate(()=>{
  const q=window.qa;q.walker.dispose();q.next=new q.WalkTraveller();
 });
 await page.waitForFunction(()=>window.qa.next.nathan.mixer);
 assert.ok(await page.evaluate(()=>!window.qa.next.fallback.visible),'Reentry reuses valid shared assets');
 await page.evaluate(()=>window.qa.next.dispose());
 assert.deepEqual(errors,[]);
 const summary={...loaded,...comparison,...movement,loadFailureFallback:true,disposedDuringLoad:true,reentry:true,errors};
 await fs.writeFile(output+'/results.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
} finally {await browser.close();}
