// Run with Vite on 5173: node scripts/check-motorcycle.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';
const output = process.env.QA_OUTPUT || '/tmp/cityzen-motorcycle';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/src/main.ts*', r => r.fulfill({ contentType: 'text/javascript', body: `
const { loadKawasakiNinja, createKawasakiNinja } = await import('/src/world/KawasakiNinja.ts');
const { CarTraveller } = await import('/src/world/explore/CarTraveller.ts');
const { PlayerFigure } = await import('/src/world/explore/PlayerFigure.ts');
const { advanceVehicleWheels } = await import('/src/world/VehicleWheels.ts');
const source = await (await fetch('/src/world/explore/PersonAvatar.ts')).text();
const T = await import(source.match(/from "([^"]*three\\.js[^"]*)"/)[1]);
await loadKawasakiNinja();
window.qa = { T, CarTraveller, PlayerFigure, advanceVehicleWheels, bike: createKawasakiNinja(() => { const m = new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial()); m.name='contact-shadow'; m.visible=false; return m; }) };
` }));
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa?.bike.getObjectByName('explore-person')?.children.length);
  await page.evaluate(() => {
    const q = window.qa, T = q.T;
    document.body.replaceChildren();
    q.scene = new T.Scene(); q.scene.background = new T.Color(0x9daeb8);
    q.scene.add(new T.HemisphereLight(0xffffff, 0x657563, 3));
    const light = new T.DirectionalLight(0xffffff, 3); light.position.set(1, 2, 3); q.scene.add(light);
    q.renderer = new T.WebGLRenderer({ antialias: true }); q.renderer.setSize(1100, 850); document.body.append(q.renderer.domElement);
    q.camera = new T.PerspectiveCamera(38, 1100 / 850, .001, 100); q.camera.position.set(.32,.23,.4); q.camera.lookAt(0,.1,0);
    q.scene.add(q.bike); q.render = () => q.renderer.render(q.scene,q.camera);
    q.advanceVehicleWheels(q.bike, .01, .25, 1/60); q.render();
  });
  await page.screenshot({ path: `${output}/traffic-rider.png` });
  const result = await page.evaluate(async () => {
    const q = window.qa, T = q.T;
    const target = { mesh:q.bike, x:30,z:30,yaw:0,v:0,leaving:-1 };
    q.world = { groundY:()=>.02, surfaceAt:()=> 'road', roadSpeedAt:()=>1.5, obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
      traffic:{takeControl:()=>true,isControlled:()=>true,syncControlled(){},setPlayer(){},getCars:()=>[],parkControlled(){}} };
    q.input = { forward:false, back:false,left:false,right:false,action:false,shift:false,use:false };
    q.traveller = new q.CarTraveller(false); q.traveller.board(q.world,target);
    q.scene.add(q.traveller.object);
    q.character = new q.PlayerFigure();
    await new Promise(resolve=>{const check=()=>q.character.avatar.figure?resolve():setTimeout(check,20);check();});
    q.traveller.enterCharacter({character:q.character,position:new T.Vector3(30-.02,.03,30-.13),yaw:0});
    const same = q.traveller.driver === q.character;
    for(let i=0;i<210;i++) q.traveller.update(1/60,q.input,q.world);
    q.traveller.object.position.set(0,0,0); q.render();
    return { same, mounted: !q.traveller.entering, driver:q.traveller.supportsDriver, oldRider:q.bike.getObjectByName('player-figure')?.position.toArray() };
  });
  assert.ok(result.same && result.mounted && result.driver, JSON.stringify(result));
  await page.screenshot({ path: `${output}/mounted.png` });
  const turning = await page.evaluate(() => {
    const q = window.qa;
    for(let i=0;i<180;i++)q.traveller.update(1/60,{...q.input,forward:true,left:true},q.world);
    const roll=q.traveller.body.rotation.x, rate=q.traveller.dynamics.yawRate;
    q.traveller.object.position.set(0,0,0);q.render();
    return {roll,rate,speed:q.traveller.v};
  });
  assert.ok(turning.roll * turning.rate * turning.speed < 0, JSON.stringify(turning));
  await page.screenshot({ path: `${output}/turning.png` });
  const exit = await page.evaluate(() => {
    const q=window.qa;
    q.traveller.update(1/60,{...q.input,use:true},q.world);
    const immediate=!!q.traveller.handoff;
    for(let i=0;i<100;i++)q.traveller.update(1/60,q.input,q.world);
    const handoff=q.traveller.handoff;
    const character=q.traveller.takeCharacter();q.traveller.dispose();character.dispose();
    return {immediate,handoff:handoff?.kind};
  });
  assert.equal(exit.immediate,false);assert.equal(exit.handoff,'walk');assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result,turning,exit,errors,output},null,2));
} finally { await browser.close(); }
