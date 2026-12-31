import {registerHooks} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BuildingType as BT,CityRoom,createEmptyGrid,planFreeformTransport,smoothTransportStroke,freeformRoadIdsAt,type Position} from '@cityzen/shared';
registerHooks({resolve(s,c,next){if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/client/src/'))return next(s.slice(0,-3)+'.ts',c);return next(s,c);}});
(globalThis as any).document??={createElement:()=>({width:0,height:0,getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const {CarManager}=await import('../src/world/CarManager.ts');
const {projectOnFreeform}=await import('../src/world/FreeformNetwork.ts');
const {CAR_SCALE}=await import('../src/world/CarScale.ts');
function fixture(west=false){
  const room=new CityRoom('reshape','Reshape','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.unlimitedMoney=true;
  room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:30.5,z:15.5}]});
  for(const b of room.state.buildings)delete b.construction;
  const scene=new THREE.Scene(),manager=new CarManager(scene),m=manager as any;m.createAmbientMesh=()=>new THREE.Group();
  for(const model of ['pickup','cheetah','mini','civic','fiesta','kansai','kawasaki','ridgeback','longhaul'])m[model+'Status']='failed';
  manager.setMaxCars(1);for(let i=0;i<60&&!m.cars.length;i++)manager.update(1/60,room.state);
  assert.ok(m.cars.length);const car=m.cars[0];
  Object.assign(car,{x:west?25.2:9.2,z:west?15.25:15.75,yaw:west?Math.PI:0,v:1.25,retiring:false});
  const trip=m.planTrip(m.network,m.network.tileAt(west?25:9,15),[west?2:0],m.network.tileAt(west?5:29,15),car);assert.ok(trip);
  m.setPath(car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));m.place(car);m.cars=[car];
  return {room,manager,m,car,scene};
}
function edit(f:ReturnType<typeof fixture>,z=16.1,complete=true){
  const ids=freeformRoadIdsAt(f.room.state.buildings,{x:4.6,z:15.5});assert.ok(ids.length);
  const result=f.room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],replaceFreeformIds:ids,freeformPath:smoothTransportStroke([{x:4.5,z:15.5},{x:17.5,z},{x:30.5,z:15.5}])});assert.ok(result.success,result.error);
  if(complete)for(const b of f.room.state.buildings)delete b.construction;
  f.room.state.buildings=[...f.room.state.buildings];
}
function observe(f:ReturnType<typeof fixture>,dt:number,seconds=6){
  let travelled=0,worstTurn=0;const id=f.car.id,mesh=f.car.mesh;
  for(let i=0;i<seconds/dt;i++){
    const {x,z,yaw}=f.car;f.manager.update(dt,f.room.state);
    assert.ok(f.m.cars.includes(f.car),'same vehicle remains in traffic');assert.equal(f.car.id,id);assert.equal(f.car.mesh,mesh);assert.equal(f.car.mesh.visible,true);assert.equal(f.car.mesh.scale.x,CAR_SCALE);
    const d=Math.hypot(f.car.x-x,f.car.z-z),turn=Math.atan2(Math.sin(f.car.yaw-yaw),Math.cos(f.car.yaw-yaw));
    assert.ok(d<.16,`position jump ${d}`);assert.ok(Math.abs(turn)<.3,`heading jump ${turn}`);
    if(d>1e-5)assert.ok(((f.car.x-x)*Math.cos(yaw)-(f.car.z-z)*Math.sin(yaw))/d>.5,'vehicle keeps driving forward');
    travelled+=d;worstTurn=Math.max(worstTurn,Math.abs(turn));
  }
  return {travelled,worstTurn};
}
test('road replacement preserves both traffic directions and merges cars smoothly onto the new lane',()=>{
  for(const west of [false,true])for(const dt of [1/60,.05]){
    const f=fixture(west),before={x:f.car.x,z:f.car.z,yaw:f.car.yaw,v:f.car.v};edit(f);
    f.manager.update(0,f.room.state);assert.deepEqual({x:f.car.x,z:f.car.z,yaw:f.car.yaw,v:f.car.v},before);
    assert.equal(f.car.retiring,false);assert.equal(f.car.routeInvalid,false);assert.equal(f.car.path.xs[0],before.x);assert.equal(f.car.path.zs[0],before.z);
    const result=observe(f,dt);assert.ok(result.travelled>3,'vehicle resumes its trip');
    const q=projectOnFreeform(f.car,f.room.state.buildings.flatMap(b=>b.freeformSegments??[]));assert.ok(q);assert.ok(Math.abs(q.distance-.25)<.03,`rejoined lane at distance ${q.distance}`);
  }
});
test('cars wait visibly through road construction and rejoin without retiring or spawning replacements',()=>{
  const f=fixture(),before={x:f.car.x,z:f.car.z};edit(f,16.1,false);
  observe(f,1/60,2);assert.equal(f.car.roadEditPending,true);assert.equal(f.car.retiring,false);assert.equal(f.m.cars.length,1);assert.deepEqual({x:f.car.x,z:f.car.z},before);
  for(const b of f.room.state.buildings)delete b.construction;f.room.state.buildings=[...f.room.state.buildings];
  assert.ok(observe(f,1/60).travelled>3);assert.equal(f.car.roadEditPending,false);assert.equal(f.car.retiring,false);
});
test('editing geometry under the same road ids updates the route instead of following the stale curve',()=>{
  const f=fixture(),old=new Map(f.room.state.buildings.map(b=>[`${b.position.x},${b.position.z}`,b]));
  f.room.state.buildings=planFreeformTransport([{x:4.5,z:15.8},{x:30.5,z:15.8}],BT.ROAD_STREET,40).map((p,i)=>({...old.get(`${p.position.x},${p.position.z}`),id:old.get(`${p.position.x},${p.position.z}`)?.id??'new'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedAt:0,placedBy:'owner'}));
  assert.ok(observe(f,1/60).travelled>3);assert.ok(f.car.z>15.95,'car follows the edited lane');assert.equal(f.car.retiring,false);
});
test('repeated edits during the merge preserve physical continuity',()=>{
  const f=fixture();for(const z of [16.1,15.1,16.2]){edit(f,z);observe(f,1/60,.4);}
  assert.ok(observe(f,1/60).travelled>3);assert.equal(f.car.retiring,false);
});
test('a removed curve without a replacement leaves cars visible at their last position',()=>{
  const f=fixture(),before={x:f.car.x,z:f.car.z};f.room.state.buildings=[];observe(f,1/60,2);
  assert.deepEqual({x:f.car.x,z:f.car.z},before);assert.equal(f.car.roadEditPending,true);
});
test('manual vehicles keep their pose during a road reshape',()=>{
  const f=fixture();f.car.manual='driving';const before={x:f.car.x,z:f.car.z,yaw:f.car.yaw};edit(f);observe(f,1/60,1);assert.deepEqual({x:f.car.x,z:f.car.z,yaw:f.car.yaw},before);
});

test('an unrelated road change preserves the current trip path',()=>{
  const f=fixture(),path=f.car.path;
  const extra=planFreeformTransport([{x:5,z:26},{x:12,z:26}],BT.ROAD_STREET,40).map((p,i)=>({id:'unrelated'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0}));
  f.room.state.buildings=[...f.room.state.buildings,...extra];f.manager.update(0,f.room.state);assert.equal(f.car.path,path);assert.ok(!f.car.roadEditPending);
});
test('same-array geometry updates with a city revision replan immediately',()=>{
  const f=fixture(),path=f.car.path;
  for(const b of f.room.state.buildings)b.freeformSegments=b.freeformSegments!.map(s=>({...s,a:{x:s.a.x,z:s.a.z+.02},b:{x:s.b.x,z:s.b.z+.02}}));
  f.room.state.updatedAt++;f.manager.update(0,f.room.state);assert.notEqual(f.car.path,path);assert.equal(f.car.routeInvalid,false);
});
test('wide freeform roads preserve inner and outer lane preferences',()=>{
  const f=fixture(),net=f.m.network;
  for(const offset of [.25,.65]){
    const tile={...net.tileAt(9,15),type:BT.ROAD_AVENUE};
    assert.equal(net.lanePreference(tile,0,9.5,15.5+offset),offset===.65?1:0);
    assert.equal(net.lanePreference(tile,2,9.5,15.5-offset),offset===.65?1:0);
  }
});
test('following traffic maintains a physical gap while both cars merge',()=>{
  const f=fixture();let second:any;
  for(let i=0;i<40&&!second;i++)second=f.m.spawnCar(f.m.network);assert.ok(second);
  Object.assign(second,{x:f.car.x-1.3,z:f.car.z,yaw:f.car.yaw,v:1.25,retiring:false});
  const trip=f.m.planTrip(f.m.network,f.m.network.tileAt(Math.floor(second.x),15),[0],f.m.network.tileAt(29,15),second);assert.ok(trip);
  f.m.setPath(second,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));f.m.place(second);f.m.cars.push(second);f.manager.setMaxCars(2);edit(f);
  for(let i=0;i<300;i++){f.manager.update(1/60,f.room.state);assert.ok(f.m.cars.includes(second));assert.ok(f.m.cars.includes(f.car));assert.ok(Math.hypot(second.x-f.car.x,second.z-f.car.z)>.35,'cars retain clearance');}
});

test('cars already driving around a bend preserve forward motion when that bend is reshaped',()=>{
  for(const reverse of [false,true]){
    const f=fixture(),arc=Array.from({length:45},(_,i)=>{const a=-2.65+i/44*2.15;return{x:17+Math.cos(a)*9,z:19+Math.sin(a)*9};});
    const roads=planFreeformTransport(arc,BT.ROAD_STREET,40).map((p,i)=>({id:'arc'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0}));
    f.room.state.buildings=roads;f.m.syncNetwork(f.room.state,0);
    const start=reverse?arc.at(-1)!:arc[0],end=reverse?arc[0]:arc.at(-1)!;
    const trip=f.m.planTrip(f.m.network,f.m.network.tileAt(Math.floor(start.x),Math.floor(start.z)),[0,1,2,3],f.m.network.tileAt(Math.floor(end.x),Math.floor(end.z)));assert.ok(trip);
    f.m.setPath(f.car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));f.car.s=trip.path.length*.3;f.m.place(f.car);f.car.v=1.1;f.car.retiring=false;
    const edited=arc.map((p,i)=>({x:p.x,z:p.z+.5*Math.sin(i/44*Math.PI)}));
    const replacement=planFreeformTransport(edited,BT.ROAD_STREET,40).map((p,i)=>({id:'edited-arc'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0}));
    f.room.state.buildings=replacement;
    assert.ok(observe(f,1/60,5).travelled>3);assert.equal(f.car.roadEditPending,false);assert.equal(f.car.retiring,false);
    const q=projectOnFreeform(f.car,replacement.flatMap(b=>b.freeformSegments));assert.ok(q&&Math.abs(q.distance-.25)<.035,'car rejoins the curved lane');
  }
});
