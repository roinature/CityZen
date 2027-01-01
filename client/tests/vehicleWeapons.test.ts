import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
(globalThis as any).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { VehicleWeapon, vehicleWeaponProfile } = await import('../src/world/explore/VehicleWeapon.ts');
const { VehicleOrdnance } = await import('../src/world/explore/VehicleOrdnance.ts');
const { Gunfire } = await import('../src/world/explore/Gunfire.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const idle = { forward:false,back:false,left:false,right:false,action:false,shift:false,use:false,lookX:0,lookY:0 };
function model(id: string) { const mesh = new THREE.Group(); mesh.userData.dlcVehicleId = `ww2-times:${id}`; mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.5,.22,.24),new THREE.MeshStandardMaterial())); return mesh; }
function world(cars: any[] = []) { return { traffic:{ getCars:()=>cars,knock:()=>true },groundY:()=>0,obstacles:{hits:()=>false,walkableTopAt:()=>-Infinity},roadSpeedAt:()=>1,state:{buildings:[],grid:[]},crowd:{startle(){}},surfaceAt:()=> 'road' } as any; }

test('only armed vehicles get mounts; tanks fire shells and mounted half-track fires bullets', () => {
  for (const id of ['military-vehicle','sherman-tank']) assert.equal(vehicleWeaponProfile(model(id))?.kind,'cannon');
  assert.equal(vehicleWeaponProfile(model('half-track'))?.kind,'machine-gun');
  assert.equal(vehicleWeaponProfile(model('staff-car')),null);
  const abrams=model('');delete abrams.userData.dlcVehicleId;abrams.userData.vehicleModel='abrams-tank';assert.equal(vehicleWeaponProfile(abrams)?.kind,'cannon');
});

test('sights follow the muzzle and cannon fire respects reload time and traverse limits', () => {
  const owner=model('military-vehicle'),root=new THREE.Group();root.add(owner);root.position.set(3,.2,4);root.rotation.y=Math.PI/2;
  const gun=new VehicleWeapon(owner,root,.5);
  const shot=gun.update(0,{aim:true,fire:true,lookX:10000,lookY:-10000});assert.ok(shot);assert.equal(shot.kind,'cannon');
  assert.equal(gun.yaw,-.18);assert.equal(gun.pitch,.42);
  assert.equal(gun.update(.1,{aim:true,fire:true,lookX:0,lookY:0}),null);
  const out={position:new THREE.Vector3(),look:new THREE.Vector3(),rigid:false};gun.sight(out);assert.equal(out.rigid,true);
  assert.ok(out.look.clone().sub(out.position).normalize().distanceTo(shot.direction)<1e-6);
  assert.ok(gun.update(2.6,{aim:true,fire:true,lookX:0,lookY:0}));gun.dispose();
});

test('mounted gun automatic rate differs from the tank reload and has a visible gun', () => {
  const owner=model('half-track'),root=new THREE.Group();root.add(owner);const gun=new VehicleWeapon(owner,root,.5);
  assert.ok(root.getObjectByName('vehicle-mounted-gun'));
  let shots=0;for(let i=0;i<120;i++)if(gun.update(1/120,{aim:true,fire:true,lookX:0,lookY:0}))shots++;
  assert.ok(shots>=9&&shots<=11,`${shots} automatic shots in a second`);gun.dispose();assert.equal(root.getObjectByName('vehicle-mounted-gun'),undefined);
});

test('bullet traces exclude their vehicle and mounted shots bypass personal ammo', () => {
  const owner=model('half-track');const traffic=[{mesh:owner,x:0,z:0,yaw:0}];
  const effects=new Gunfire();assert.equal(effects.buildScene({x:0,y:.1,z:0},2,world(traffic),owner).traffic.length,0);
  let fired:any[]=[];(effects as any).fire=(...args:any[])=>fired.push(args);
  const ordnance=new VehicleOrdnance(effects);ordnance.fire({kind:'machine-gun',muzzle:new THREE.Vector3(),direction:new THREE.Vector3(1,0,0),owner},world(traffic));
  assert.equal(fired.length,1);assert.equal(fired[0][0],'rifle');assert.equal(fired[0][7].owner,owner);assert.equal(ordnance.group.children.length,0);
});

test('cannon shells fly with gravity, hit walls at coarse frame rates and clean up', () => {
  const effects=new Gunfire(),ordnance=new VehicleOrdnance(effects),owner=model('military-vehicle');let blasts=0;
  (effects as any).vehicleBlast=()=>blasts++;
  const w=world();w.obstacles.hits=(x:number)=>x>=.9&&x<=1.1;
  ordnance.fire({kind:'cannon',muzzle:new THREE.Vector3(0,.3,0),direction:new THREE.Vector3(1,0,0),owner},w);
  assert.equal(ordnance.group.children.length,1);
  ordnance.update(.02);assert.ok(ordnance.group.children[0].position.x>0);assert.ok(ordnance.group.children[0].position.y<.3);
  ordnance.update(.2);assert.equal(blasts,1);assert.equal(ordnance.group.children.length,0);
  ordnance.fire({kind:'cannon',muzzle:new THREE.Vector3(0,.3,0),direction:new THREE.Vector3(1,0,0),owner},world());ordnance.clear();assert.equal(ordnance.group.children.length,0);
});

test('blast damages nearby cars, excludes the firing vehicle and does not pass through walls', () => {
  const owner=model('military-vehicle'),target=model('staff-car');target.position.set(.25,0,0);
  const cars=[{mesh:owner,x:0,z:0,yaw:0},{mesh:target,x:.25,z:0,yaw:0}];let knocks=0;
  const w=world(cars);w.traffic.knock=()=>{knocks++;return true};const effects=new Gunfire();
  effects.vehicleBlast(new THREE.Vector3(0,.1,0),w,owner);assert.equal(knocks,1);
  w.obstacles.hits=()=>true;effects.vehicleBlast(new THREE.Vector3(0,.1,0),w,owner);assert.equal(knocks,1);
});

test('boarding an armed vehicle enables the same aim/fire input and a rigid gun sight', () => {
  const owner=model('military-vehicle');const target={id:1,mesh:owner,x:4,z:4,yaw:0,v:0};const w=world([target]);
  Object.assign(w.traffic,{takeControl:()=>true,hasDriver:()=>false,isControlled:()=>true,syncControlled(){},setPlayer(){},parkControlled(){}});
  const driver=new CarTraveller(false);assert.equal(driver.board(w,target),true);let fired=0;w.fireVehicle=()=>fired++;
  // The fake body has no door animation; drive the actual traveller update path.
  for(let i=0;i<3;i++)driver.update(1/60,{...idle,aim:true,fire:true},w);
  assert.equal(fired,1);assert.ok(driver.armament?.aiming);
  const out={position:new THREE.Vector3(),look:new THREE.Vector3(),rigid:false};driver.shot(0,out);assert.equal(out.rigid,true);driver.dispose();
});


test('mounted bullets hit the rifle target path without hitting the owner first', () => {
  const owner = model('half-track'), effects = new Gunfire(), ordnance = new VehicleOrdnance(effects);
  const person = { x: 1, z: 0, scale: 1, presence: 1 }; let hits = 0;
  effects.targets = { people: () => [person], shoot: (hit, _x, _z, power) => { assert.equal(hit, person); assert.equal(power, .85); hits++; return true; } };
  ordnance.fire({ kind:'machine-gun', muzzle:new THREE.Vector3(0,.08,0), direction:new THREE.Vector3(1,0,0), owner }, world([{ mesh:owner, x:0, z:0, yaw:0 }]));
  assert.equal(hits, 1);
});


test('cannon muzzle flash fades quickly while detached smoke drifts, rises and dissipates', () => {
 const effects=new Gunfire(),at=new THREE.Vector3(2,.3,3),direction=new THREE.Vector3(1,0,0);
 effects.vehicleFlash(at,.1,direction);effects.update(.016);
 const puffs=(effects as any).puffs as Array<any>,flash=puffs.filter(p=>p.life>0&&p.life<.1),smoke=puffs.filter(p=>p.life>.5);
 assert.equal(flash.length,3);assert.equal(smoke.length,7);assert.ok(flash.every(p=>p.sprite.visible));
 const light=effects.group.getObjectByName('cannon-muzzle-light') as THREE.PointLight;assert.ok(light.intensity>0);
 const old=smoke[0].sprite.position.clone(),opacity=smoke[0].material.opacity;at.set(100,100,100);
 effects.update(.15);assert.ok(flash.every(p=>!p.sprite.visible));assert.equal(light.intensity,0);
 assert.ok(smoke.every(p=>p.sprite.visible));assert.ok(smoke[0].sprite.position.x>old.x&&smoke[0].sprite.position.y>old.y);assert.ok(smoke[0].sprite.position.x<3);assert.ok(smoke[0].material.opacity<opacity);
 effects.update(2);assert.ok(smoke.every(p=>!p.sprite.visible));effects.vehicleFlash(new THREE.Vector3(),.1);effects.clear();assert.equal(light.intensity,0);assert.ok(puffs.every(p=>!p.sprite.visible));
});

test('a real shell hits another vehicle once, does heavy damage and spares its owner', () => {
  const owner = model('military-vehicle'), target = model('staff-car'); target.position.set(1, 0, 0);
  const w = world([{ mesh: owner, x: 0, z: 0, yaw: 0 }, { mesh: target, x: 1, z: 0, yaw: 0 }]);
  const effects = new Gunfire(), ordnance = new VehicleOrdnance(effects); let impacts = 0;
  w.blastAt = () => impacts++;
  ordnance.fire({ kind: 'cannon', muzzle: new THREE.Vector3(.3, .14, 0), direction: new THREE.Vector3(1, 0, 0), owner }, w);
  ordnance.update(.1); ordnance.update(.1);
  assert.equal(impacts, 1); assert.equal(ordnance.group.children.length, 0);
  assert.equal(target.userData.damage.total, .75); assert.equal(owner.userData.damage, undefined);
  effects.update(3); assert.ok((effects as any).puffs.every((p: any) => !p.sprite.visible));
});

test('shell impact forwards its surface and inside point once for authoritative building damage', () => {
  const effects = new Gunfire(), ordnance = new VehicleOrdnance(effects), w = world(); const impacts: number[][] = [];
  w.obstacles.hits = (x: number) => x >= 1 && x <= 1.3; w.blastAt = (...args: number[]) => impacts.push(args);
  ordnance.fire({ kind: 'cannon', muzzle: new THREE.Vector3(0, .3, 0), direction: new THREE.Vector3(1, 0, 0), owner: model('military-vehicle') }, w);
  ordnance.update(.2); ordnance.update(.2); assert.equal(impacts.length, 1);
  assert.ok(impacts[0][0] < 1.03); assert.ok(impacts[0][3] >= 1); assert.ok(impacts[0][3] > impacts[0][0]);
});

test('explosions above the blast radius do not damage vehicles underneath', () => {
  const target = model('staff-car'), w = world([{ mesh: target, x: 0, z: 0, yaw: 0 }]);
  new Gunfire().vehicleBlast(new THREE.Vector3(0, 3, 0), w, model('military-vehicle'));
  assert.equal(target.userData.damage, undefined);
});

test('building impacts resolve home and neighbouring towns into local coordinates', async () => {
  const { ExploreWorld } = await import('../src/world/explore/ExploreWorld.ts');
  const { createEmptyGrid } = await import('@cityzen/shared');
  const w = new ExploreWorld({} as any, {} as any, {} as any, () => null as any);
  const grid = createEmptyGrid(); w.state = { id: 'home', grid, buildings: [] } as any;
  const remote = createEmptyGrid(); remote[0][4].buildingId = 'remote-building';
  w.region = (dx, dz) => dx === 1 && dz === 0 ? { grid: remote, town: { cityId: 'neighbour', name: 'Neighbour' }, typeOf: () => undefined, slabOf: () => undefined, obstacles: null } : null;
  (w as any).groundY = () => 2;
  const impacts: any[] = []; w.shellBlast = (...args) => impacts.push(args);
  w.blastAt(4, 2.3, 4, 4.04, 4); w.blastAt(grid.length + .01, 2.4, 4, grid.length + .05, 4);
  assert.equal(impacts[0][0], 'home'); assert.equal(impacts[0][1], 4);
  assert.equal(impacts[1][0], 'neighbour'); assert.ok(Math.abs(impacts[1][1] - .01) < 1e-6); assert.equal(impacts[1][4], 'remote-building');
  w.blastAt(-100, 2, -100, -100, -100); assert.equal(impacts.length, 2);
});
