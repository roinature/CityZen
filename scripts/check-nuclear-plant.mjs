import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const page=await browser.newPage({viewport:{width:1400,height:950}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/src/main.ts*',r=>r.fulfill({contentType:'text/javascript',body:`
const [THREE, nuclear, services, styles, {CityRenderer}, {createGalleryCatalog}] = await Promise.all([
import('/node_modules/.vite/deps/three.js'),import('/src/world/NuclearPlant.ts'),import('/src/world/ServiceModels.ts'),import('/src/world/CityStyle.ts'),import('/src/world/CityRenderer.ts'),import('/src/ui/ModelGalleryCatalog.ts')]);
window.qa={THREE,...nuclear,...services,...styles,CityRenderer,createGalleryCatalog};`}));
try {
  await page.route('**/models/nuclear-plant/*.glb',r=>r.abort());
  await page.goto(process.env.QA_URL || 'http://localhost:5173');
  await page.waitForFunction(()=>window.qa);
  await page.evaluate(()=>{
    const q=window.qa;q.scene=new q.THREE.Scene();q.city=new q.CityRenderer(q.scene,new q.THREE.Group());
    q.lot={id:'nuclear',type:'energy_nuclear_plant',position:{x:0,z:0},placedBy:'qa',placedAt:0};
    q.city.syncModels([q.lot],q.CITY_STYLES.classic);
  });
  await page.waitForFunction(()=>!window.qa.city.nuclearLoading);
  assert.equal(await page.evaluate(()=>window.qa.hasNuclearPlant()),false,'Failed load preserves fallback');
  assert.ok(await page.evaluate(()=>window.qa.city.models.get('nuclear').group.children.length>0));
  await page.unroute('**/models/nuclear-plant/*.glb');
  await page.evaluate(()=>window.qa.city.syncModels([window.qa.lot],window.qa.CITY_STYLES.classic));
  await page.waitForFunction(()=>window.qa.hasNuclearPlant());
  const result=await page.evaluate(()=>{
    const q=window.qa, T=q.THREE;
    q.city.syncModels([q.lot],q.CITY_STYLES.classic);
    const variant=q.city.models.get('nuclear').variant;
    const levels=[0,1,2,3].map(level=>{
      const object=q.buildServiceModelMesh('energy_nuclear_plant',q.CITY_STYLES.classic,undefined,undefined,undefined,level);
      const bounds=new T.Box3().setFromObject(object);
      const meshes=[];object.traverse(c=>{if(c.isMesh)meshes.push(c)});
      const count=meshes.length;
      const tiers=meshes.map(m=>m.userData.tier);
      const size=bounds.getSize(new T.Vector3()).toArray();
      object.traverse(c=>{if(c.isMesh){c.geometry.dispose();c.material.dispose()}});
      return {level,count,tiers,size,min:bounds.min.toArray()};
    });
    // Disposing every tier must leave the cached template usable.
    const fresh=q.createNuclearPlant(3);let triangles=0;
    fresh.traverse(c=>{if(c.isMesh){triangles+=(c.geometry.index?.count??c.geometry.attributes.position.count)/3;c.geometry.dispose();c.material.dispose();}});
    q.city.syncModels([],q.CITY_STYLES.classic);
    const removed=q.city.models.size===0;
    q.city.syncModels([{...q.lot,upgradeLevel:3}],q.CITY_STYLES.classic);
    const rebuilt=q.city.models.get('nuclear').group;
    if (!rebuilt.getObjectByName('forma-nuclear-plant')) throw new Error('City rebuild did not use the Forma model');
    const gallery=q.createGalleryCatalog().find(m=>m.id==='energy_nuclear_plant');
    // Render the actual service model with an adult-height reference beside its entry.
    document.body.replaceChildren();document.body.style.margin='0';
    const renderer=new T.WebGLRenderer({antialias:true});renderer.setSize(1400,950);renderer.setPixelRatio(1);
    renderer.setClearColor(0xdde5e6);renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled=true;document.body.append(renderer.domElement);
    const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x839494,1.6));
    const sun=new T.DirectionalLight(0xffefd4,2);sun.position.set(-3,7,4);scene.add(sun);
    const station=q.buildServiceModelMesh('energy_nuclear_plant',q.CITY_STYLES.classic,undefined,undefined,undefined,3);scene.add(station);
    const person=new T.Mesh(new T.CapsuleGeometry(.026,.09,4,8),new T.MeshStandardMaterial({color:0xe46436}));person.position.set(.65,.071,1.55);scene.add(person);
    const camera=new T.PerspectiveCamera(35,1400/950,.01,100);camera.position.set(5.5,4.6,6.4);camera.lookAt(0,1,0);
    renderer.render(scene,camera);
    return {variant,levels,triangles,removed,galleryFile:gallery.file,drawCalls:renderer.info.render.calls,doorWorld:2.1*q.NUCLEAR_METRES_TO_WORLD,adultWorld:.142};
  });
  assert.ok(result.variant.startsWith('forma:'));
  assert.ok(result.removed);
  for(const l of result.levels){assert.ok(l.size[0]<4&&l.size[2]<4);assert.ok(Math.abs(l.min[1])<1e-6);assert.ok(l.tiers.every(t=>t<=l.level));assert.ok(l.count<=18);}
  assert.ok(result.levels[3].count>result.levels[0].count);
  assert.ok(result.triangles > 18000 && result.triangles < 32000);
  assert.equal(result.galleryFile,'models/nuclear-plant/nuclear-plant.glb');
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'client/public/models/nuclear-plant/in-game.png'});
  await fs.writeFile('client/public/models/nuclear-plant/integration.json',JSON.stringify({...result,browserErrors:errors},null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}finally{await browser.close();}
