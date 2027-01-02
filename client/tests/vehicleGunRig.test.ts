import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
registerHooks({ resolve(s,c,n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0,-3)+'.ts' : s,c); } });
const { gunPartOf,gunRigSpecOf,prepareGunParts,installVehicleGunRig } = await import('../src/world/VehicleGunRig.ts');
const { VehicleWeapon } = await import('../src/world/explore/VehicleWeapon.ts');
type GunPart=import('../src/world/VehicleGunRig.ts').GunPart;
(globalThis as any).self ??= globalThis;

async function fixture(id: string) {
  const path=id==='abrams-tank'?`../../dlc/modern-extras/models/${id}.glb`:`../../dlc/ww2-times/models/${id}.glb`;
  const b=await readFile(new URL(path,import.meta.url));const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length) as ArrayBuffer,'');scene.updateMatrixWorld(true);
  const spec=gunRigSpecOf(scene)!;assert.ok(spec);const parts:GunPart[]=[],root=new THREE.Group();root.userData.dlcVehicleId=`ww2-times:${id}`;
  scene.traverse(node=>{if(!(node instanceof THREE.Mesh))return;const geometry=node.geometry.clone().applyMatrix4(node.matrixWorld),part=gunPartOf(node);
    if(part)parts.push({geometry,material:node.material,part});else root.add(new THREE.Mesh(geometry,node.material));
  });
  prepareGunParts(parts,spec,new THREE.Vector3());installVehicleGunRig(root,parts,spec);root.updateMatrixWorld(true);
  return {scene,root,parts,spec,rig:root.userData.vehicleGunRig};
}
for(const id of ['military-vehicle','sherman-tank','abrams-tank']) {
 test(`${id} keeps its complete rest shape and articulates only the weapon`,async()=>{
  const {scene,root,rig}=await fixture(id);const original=new THREE.Box3().setFromObject(scene),rest=new THREE.Box3().setFromObject(root);
  assert.ok(original.min.distanceTo(rest.min)<1e-5&&original.max.distanceTo(rest.max)<1e-5);
  const hull=root.children.find(node=>node instanceof THREE.Mesh)!;const held=hull.matrixWorld.clone();const before=rig.muzzle.getWorldPosition(new THREE.Vector3());
  rig.aim(.14,.3);assert.ok(rig.muzzle.getWorldPosition(new THREE.Vector3()).distanceTo(before)>.005);assert.deepEqual(hull.matrixWorld.elements,held.elements);
  assert.equal(rig.barrel.rotation.z,.3);
  rig.aim(0,0);const reset=new THREE.Box3().setFromObject(root);assert.ok(original.min.distanceTo(reset.min)<1e-5&&original.max.distanceTo(reset.max)<1e-5);
 });
 test(`${id} keeps the sight and shell origin on the moving muzzle`,async()=>{
  const {root,rig}=await fixture(id);const body=new THREE.Group();body.add(root);body.position.set(3,.1,5);body.rotation.y=.6;
  const weapon=new VehicleWeapon(root,body,1);weapon.update(0,{aim:true,fire:false,lookX:-100,lookY:-80});
  const actual=rig.muzzle.getWorldPosition(new THREE.Vector3());
  const shot=weapon.update(0,{aim:true,fire:true,lookX:0,lookY:0});assert.ok(shot);
  const forward=new THREE.Vector3(1,0,0).transformDirection(rig.muzzle.matrixWorld);
  assert.ok(shot.muzzle.distanceTo(actual)<1e-6);assert.ok(shot.direction.distanceTo(forward)<1e-6);
  const out={position:new THREE.Vector3(),look:new THREE.Vector3(),rigid:false};weapon.sight(out);assert.ok(out.look.sub(out.position).normalize().distanceTo(forward)<1e-6);
  weapon.dispose();
 });
}
test('turreted tanks turn through a full circle; the fixed assault gun retains its mount limits',async()=>{
 const tank=await fixture('sherman-tank');tank.rig.aim(Math.PI*2+.7,100);assert.ok(Math.abs(tank.rig.turret.rotation.y-.7)<1e-6);assert.equal(tank.rig.barrel.rotation.z,.42);
 const assault=await fixture('military-vehicle');assault.rig.aim(2,-2);assert.equal(assault.rig.turret.rotation.y,.18);assert.equal(assault.rig.barrel.rotation.z,-.14);
});
test('instances share weapon geometry but have independent yaw and elevation',async()=>{
 const first=await fixture('sherman-tank'),second=new THREE.Group();installVehicleGunRig(second,first.parts,first.spec);
 first.rig.aim(1,.2);assert.equal(second.userData.vehicleGunRig.turret.rotation.y,0);assert.equal(second.userData.vehicleGunRig.barrel.rotation.z,0);
 const a=first.rig.recoil.children.find((n:THREE.Object3D)=>n instanceof THREE.Mesh),b=second.userData.vehicleGunRig.recoil.children.find((n:THREE.Object3D)=>n instanceof THREE.Mesh);assert.equal(a.geometry,b.geometry);
});


test('batched stationary tanks redraw when their turret pose changes',async()=>{
 const {CarBatches}=await import('../src/world/CarBatches.ts');
 const {root,rig}=await fixture('sherman-tank'),scene=new THREE.Scene();scene.add(root);
 const batches=new CarBatches(scene),camera=new THREE.PerspectiveCamera(50,1,.01,100);camera.position.set(5,4,5);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 const draw=()=>{batches.begin(camera);batches.add(root);batches.end();return scene.children.filter(n=>n instanceof THREE.InstancedMesh).map(n=>Array.from((n as THREE.InstancedMesh).instanceMatrix.array).join(',')).join('|');};
 const before=draw();rig.aim(.9,.2);const after=draw();assert.notEqual(after,before);assert.deepEqual(root.position.toArray(),[0,0,0]);batches.clear();
});


test('cannon recoil slides backwards on the aimed bore and returns without moving the turret',async()=>{
 const {root,rig}=await fixture('sherman-tank');root.scale.setScalar(.35);root.rotation.set(.1,.6,-.05);rig.aim(.7,.3);
 const hinge=rig.barrel.getWorldPosition(new THREE.Vector3()),before=rig.muzzle.getWorldPosition(new THREE.Vector3());
 const forward=new THREE.Vector3(1,0,0).transformDirection(rig.muzzle.matrixWorld),yaw=rig.turret.rotation.y,pitch=rig.barrel.rotation.z;
 rig.kickRecoil();const delta=rig.muzzle.getWorldPosition(new THREE.Vector3()).sub(before);
 assert.ok(delta.dot(forward)<0);assert.ok(delta.clone().cross(forward).length()<1e-6);assert.ok(Math.abs(delta.length()-rig.recoilStroke*.35)<1e-6);
 assert.ok(rig.barrel.getWorldPosition(new THREE.Vector3()).distanceTo(hinge)<1e-6);
 let previous=rig.recoil.position.x;
 for(let i=0;i<20;i++){rig.updateRecoil(.05);assert.ok(rig.recoil.position.x>=previous-1e-10);assert.ok(rig.recoil.position.x<=0);previous=rig.recoil.position.x;}
 assert.equal(rig.recoil.position.x,0);assert.equal(rig.turret.rotation.y,yaw);assert.equal(rig.barrel.rotation.z,pitch);assert.ok(rig.muzzle.getWorldPosition(new THREE.Vector3()).distanceTo(before)<1e-6);
});
test('a shot applies recoil once, cooldown cannot retrigger it, and leaving the gun restores its barrel',async()=>{
 const {root,rig}=await fixture('military-vehicle'),body=new THREE.Group();body.add(root);const gun=new VehicleWeapon(root,body,1);
 gun.update(0,{aim:true,fire:true,lookX:0,lookY:0});assert.equal(rig.recoil.position.x,-rig.recoilStroke);
 assert.equal(gun.update(.2,{aim:true,fire:true,lookX:0,lookY:0}),null);assert.ok(rig.recoil.position.x>-rig.recoilStroke);
 gun.dispose();assert.equal(rig.recoil.position.x,0);
});
test('recoil state belongs to an instance and a stopped clock does not animate it',async()=>{
 const first=await fixture('abrams-tank'),second=new THREE.Group();installVehicleGunRig(second,first.parts,first.spec);
 first.rig.kickRecoil();first.rig.updateRecoil(0);assert.equal(first.rig.recoil.position.x,-first.rig.recoilStroke);assert.equal(second.userData.vehicleGunRig.recoil.position.x,0);
 first.rig.kickRecoil();assert.equal(first.rig.recoil.position.x,-first.rig.recoilStroke,'another impulse never accumulates an excessive stroke');
});

test('an aimed tank keeps the same tight pedestrian hull instead of a cannon-sized invisible barrier', async () => {
 const {vehicleBoxes,pushOut,nearestOnBoxes}=await import('../src/world/explore/VehicleApproach.ts');
 const {bodyExtents}=await import('../src/world/VehicleExtents.ts');
 const a=await fixture('abrams-tank'),b=await fixture('abrams-tank');
 const car=(root:THREE.Group)=>({mesh:root,x:3,z:5,yaw:0,v:0} as any);
 a.root.scale.setScalar(.625);b.root.scale.setScalar(.625);b.rig.aim(Math.PI/2,.3);
 const rest=vehicleBoxes(car(a.root))[0],aimed=vehicleBoxes(car(b.root))[0];
 assert.ok(Math.abs(rest.halfLength-aimed.halfLength)<1e-6);assert.ok(Math.abs(rest.halfWidth-aimed.halfWidth)<1e-6);
 assert.ok(Math.abs(rest.x-aimed.x)<1e-6);assert.ok(Math.abs(rest.z-aimed.z)<1e-6);
 assert.ok(aimed.halfWidth<bodyExtents(b.root).halfWidth*.8,'the gun no longer blocks the empty space beside the tracks');
 const stood=pushOut([aimed],aimed.x,aimed.z);assert.ok(Math.abs(nearestOnBoxes([aimed],stood.x,stood.z).distance-.024)<1e-6);
});
