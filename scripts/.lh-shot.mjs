import fs from 'node:fs/promises'; import { chromium } from 'playwright-core';
const out=process.argv[2]; const id=process.argv[3]||'longhaul'; await fs.mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await b.newPage({viewport:{width:1300,height:850}}); page.on('pageerror',e=>console.log('ERR',e.message));
await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
const source = await (await fetch('/src/world/explore/PersonAvatar.ts')).text();
const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
const {GLTFLoader}=await import('/@id/three/addons/loaders/GLTFLoader.js');
const {MeshoptDecoder}=await import('/@id/three/addons/libs/meshopt_decoder.module.js');
const {RoomEnvironment}=await import('/@id/three/addons/environments/RoomEnvironment.js');
const g=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/models/${id}/${id}.glb?'+Date.now());
document.body.replaceChildren(); const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); r.setSize(1300,850); document.body.append(r.domElement); r.toneMapping=T.ACESFilmicToneMapping;
const s=new T.Scene(); s.background=new T.Color(0xf2f2f2); s.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
const l=new T.DirectionalLight(0xffffff,2); l.position.set(1,2,2); s.add(l); s.add(g.scene);
const c=new T.PerspectiveCamera(24,1300/850,.01,50);
window.shot=(p,t,f=24)=>{c.fov=f;c.updateProjectionMatrix();c.position.set(...p);c.lookAt(...t);r.render(s,c);}; window.ready=1;`}));
await page.goto('http://localhost:5173'); await page.waitForFunction(()=>window.ready,null,{timeout:40000});
const V={side:[[0,.4,2.3],[0,.27,0]],tq:[[1.4,.55,1.3],[0,.26,0]],front:[[1.9,.4,0],[0,.27,0]],rear:[[-1.7,.85,0],[0,.25,0]],left:[[-1.6,.8,-2.2],[0,.26,0]],nose:[[1.5,.6,.9],[.25,.36,0],16],dash:[[-.75,.85,.25],[.15,.42,0],24],engine:[[.3,.35,1.5],[.02,.2,0],18]};
for(const [n,a] of Object.entries(V)){await page.evaluate(a=>window.shot(...a),a);await page.screenshot({path:out+'/'+n+'.png'});}
await b.close();
