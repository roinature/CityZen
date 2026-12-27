import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CAR_SCALE } = await import('../src/world/CarScale.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
let id=0;
function fixture(edge=false, garage=false) {
  const state=new CityRoom('traffic-lifecycle','Traffic lifecycle','qa','QA').state;
  state.grid=createEmptyGrid(); state.buildings=[];
  const add=(type:BT,x:number,z:number)=>state.buildings.push({id:`life-${id++}`,type,position:{x,z},placedBy:'qa',placedAt:0} as PlacedBuilding);
  if(edge) for(let x=0;x<state.grid.length;x++) add(BT.ROAD_STREET,x,10);
  else {
    for(let x=4;x<=24;x++){add(BT.ROAD_STREET,x,10);add(BT.ROAD_STREET,x,22);}
    for(let z=11;z<22;z++){add(BT.ROAD_STREET,4,z);add(BT.ROAD_STREET,24,z);}
  }
  if(garage)add(BT.POLICE_STATION,10,11);
  const manager=new CarManager(new THREE.Scene());
  // Only route/lifecycle behavior is under test; imported GLB loading has its own browser checks.
  const m=manager as any;m.createAmbientMesh=()=>{const mesh=new THREE.Group();mesh.scale.setScalar(.65);return mesh;};
  for(const model of ['pickup','cheetah','mini','civic'])m[`${model}Status`]='failed';
  // The station is here for its garage: its parking bay counts as driven out of, so it stays empty.
  for(const b of state.buildings)if(b.type===BT.POLICE_STATION)m.takenStalls.set(`${b.id}#unit`,b.id);
  manager.setMaxCars(1);
  for(let i=0;i<100&&!m.cars.length;i++)manager.update(1/60,state);
  assert.equal(m.cars.length,1,'fixture spawned an ambient car');
  return {manager,m,state,car:m.cars[0]};
}
function advance(f:ReturnType<typeof fixture>,seconds:number) {
  for(let i=0;i<seconds*60;i++) {
    f.manager.update(1/60,f.state);
    for(const car of f.m.cars)assert.equal(car.mesh.scale.x,car.service ? 1 : CAR_SCALE,'traffic must keep its configured scale');
  }
}
test('closed-city trips keep their configured scale instead of deleting at endpoints',()=>{
  const f=fixture();const original=f.car;let route=original.path,changes=0;
  for(let i=0;i<180*60;i++) {
    f.manager.update(1/60,f.state);
    assert.ok(f.m.cars.includes(original),'visible car must not disappear at a trip end');
    assert.equal(original.mesh.scale.x,CAR_SCALE);assert.equal(original.mesh.visible,true);
    if(route!==original.path){changes++;route=original.path;}
  }
  assert.ok(changes>=2,`car continued its route ${changes} times`);
});
test('lowering traffic count or disabling traffic cannot erase a trapped car',()=>{
  for(const disable of [false,true]) {
    const f=fixture();f.manager.setMaxCars(0);if(disable)f.manager.setEnabled(false);
    advance(f,50);
    assert.ok(f.m.cars.includes(f.car));assert.equal(f.car.mesh.visible,true);assert.equal(f.car.leaving,-1);
  }
});
test('retiring traffic drives completely beyond a map boundary',()=>{
  const f=fixture(true);f.car.s=f.car.path.length/2;f.m.place(f.car);f.manager.setMaxCars(0);
  let removed:any;
  const remove=f.m.removeMesh.bind(f.m);f.m.removeMesh=(car:any)=>{removed={x:car.x,z:car.z,scale:car.mesh.scale.x};remove(car);};
  advance(f,180);
  assert.ok(removed,'car reached a real exit');assert.equal(removed.scale,CAR_SCALE);
  const size=f.state.grid.length;
  assert.ok(removed.x<-.25||removed.z<-.25||removed.x>size+.25||removed.z>size+.25);
});
test('retiring traffic enters an enclosed garage before removal',()=>{
  const f=fixture(false,true);f.manager.setEnabled(false);f.manager.setMaxCars(0);
  let removed:any;
  const remove=f.m.removeMesh.bind(f.m);f.m.removeMesh=(car:any)=>{removed={x:car.x,z:car.z,garage:car.garage,scale:car.mesh.scale.x};remove(car);};
  advance(f,180);
  assert.ok(removed,'car entered a garage');assert.equal(removed.scale,CAR_SCALE);
  const depot=f.m.depots.get(removed.garage);assert.ok(depot);
  assert.ok(Math.hypot(removed.x-depot.bayX,removed.z-depot.bayZ)<.05);
});
test('bulldozed routes leave cars visible and restored roads recover without teleporting',()=>{
  const f=fixture();const roads=f.state.buildings;const before={x:f.car.x,z:f.car.z};
  f.state.buildings=[];advance(f,10);
  assert.ok(f.m.cars.includes(f.car));assert.equal(f.car.mesh.visible,true);assert.equal(f.car.x,before.x);assert.equal(f.car.z,before.z);
  f.state.buildings=[...roads];f.manager.setMaxCars(0);
  let distance=0,x=f.car.x,z=f.car.z;
  for(let i=0;i<20*60;i++){
    f.manager.update(1/60,f.state);assert.ok(f.m.cars.includes(f.car));
    const step=Math.hypot(f.car.x-x,f.car.z-z);assert.ok(step<.1,`unexpected position jump: ${step}`);distance+=step;x=f.car.x;z=f.car.z;
  }
  assert.ok(distance>1,'car resumed driving on restored roads');
});
test('watchdog gives a stuck car an exit plan instead of a shrink timer',()=>{
  const f=fixture();f.car.stuckTotal=31;advance(f,2);
  assert.ok(f.car.retiring);assert.ok(f.m.cars.includes(f.car));assert.equal(f.car.leaving,-1);assert.equal(f.car.mesh.visible,true);
});
test('long legitimate signal waits do not trigger watchdog retirement',()=>{
  const f=fixture();f.m.control=(car:any)=>{car.controlGap=0;};advance(f,65);
  assert.ok(f.m.cars.includes(f.car));assert.ok(!f.car.retiring);assert.equal(f.car.mesh.visible,true);
});
test('waiting retirees occupy population slots and resume when the limit rises',()=>{
  const f=fixture();f.manager.setMaxCars(0);advance(f,30);assert.ok(f.car.retiring);
  f.manager.setMaxCars(1);advance(f,1);assert.equal(f.m.cars.length,1);assert.equal(f.m.cars[0],f.car);assert.ok(!f.car.retiring);
  f.car.stuckTotal=31;advance(f,1);assert.ok(f.car.retiring);advance(f,30);assert.equal(f.m.cars.length,1,'a visible retiree must not generate replacement cars');
});
test('mid-block reroutes start at the car and continue forward in the same lane',()=>{
  const f=fixture();const net=f.m.network,from=net.tileAt(8,10),goal=net.tileAt(20,10);
  Object.assign(f.car,{x:8.85,z:10.75,yaw:0});
  const trip=f.m.planTrip(net,from,[0],goal,f.car);assert.ok(trip);
  f.m.continueFromHere(f.car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));
  const p=f.car.path;assert.equal(p.xs[0],8.85);assert.equal(p.zs[0],10.75);
  assert.ok(p.xs[1]>p.xs[0],'first movement must not return to the tile midpoint');
  assert.ok(Math.abs(p.zs[1]-10.75)<.001,'must retain the current traffic lane');
});
test('a route continuing around a corner keeps the incoming heading',()=>{
  const f=fixture();const net=f.m.network,from=net.tileAt(4,10),goal=net.tileAt(15,10);
  Object.assign(f.car,{x:4.75,z:10.5,yaw:Math.PI/2});
  const trip=f.m.planTrip(net,from,[3],goal,f.car);assert.ok(trip);
  assert.equal(trip.steps[0].dir,3,'cannot replace the incoming direction with the outgoing one');
  const p=trip.path;assert.equal(p.xs[0],f.car.x);assert.equal(p.zs[0],f.car.z);
  assert.ok(p.zs[1]<p.zs[0],'turn must begin forward, not by backing up');
});
test('a car just past a garage steers forward into its driveway instead of reversing',()=>{
  const f=fixture(false,true);const depot=[...f.m.depots.values()][0] as any;
  Object.assign(f.car,{x:depot.mouthX+.3,z:10.75,yaw:0});
  assert.equal(f.m.garageEntryPath(f.car,depot),null,'passed entrances require another lap');
  f.car.s=0;f.car.seg=0;f.car.dirs=[0];f.car.retiring=true;
  assert.ok(f.m.planDeparture(f.car),'a forward loop must approach the garage again');
  assert.ok(f.car.path.length>10,'must circle the block instead of backing up');
  f.car.leaderGap=f.car.controlGap=Infinity;f.car.v=0;
  let worst=1;
  for(let i=0;i<180*60&&f.car.leaving<0;i++){
    const {x,z,yaw}=f.car;f.m.move(f.car,1/60);
    const dx=f.car.x-x,dz=f.car.z-z,ds=Math.hypot(dx,dz);
    if(ds>.001)worst=Math.min(worst,(dx*Math.cos(yaw)-dz*Math.sin(yaw))/ds);
  }
  assert.ok(worst>0,`driveway motion must face forward (${worst})`);
  assert.ok(Math.hypot(f.car.x-depot.bayX,f.car.z-depot.bayZ)<.05);
});
test('reroutes retain either lane of a wide road',()=>{
  const f=fixture();const roads=[];
  for(let x=4;x<26;x++)roads.push({id:`avenue-${x}`,type:BT.ROAD_AVENUE,position:{x,z:10},orientation:'EW',placedBy:'qa',placedAt:0});
  const net=new f.m.network.constructor(roads,64);
  for(const z of [11.25,11.75]){
    Object.assign(f.car,{x:8.85,z,yaw:0});
    const trip=f.m.planTrip(net,net.tileAt(8,11),[0],net.tileAt(20,11),f.car);assert.ok(trip);
    assert.ok(trip.path.zs.every((value:number)=>Math.abs(value-z)<1e-6),'route must retain the chosen wide-road lane');
    assert.ok(trip.path.xs[1]>f.car.x);
  }
});

test('traffic faces forward through dead-end turnarounds over repeated trips',()=>{
  for(const dt of [1/60,.05]) {
    const f=fixture();
    f.state.buildings=f.state.buildings.filter((b:any)=>b.position.z===10);
    f.manager.clear();
    for(const model of ['pickup','cheetah','mini','civic','fiesta','kansai','kawasaki','ridgeback','longhaul'])f.m[`${model}Status`]='failed';
    f.manager.update(dt,f.state);
    const net=f.m.network;
    const trip=f.m.planTrip(net,net.tileAt(24,10),[0],net.tileAt(4,10),{x:24.5,z:10.75,yaw:0});
    assert.ok(trip);
    const car=f.car;
    Object.assign(car,{x:24.5,z:10.75,yaw:0,v:0,retiring:false,leaving:-1,retryAt:0,leaderGap:Infinity,controlGap:Infinity});
    f.m.setPath(car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));
    f.m.cars=[car];
    let distance=0;
    for(let i=0;i<180/dt;i++) {
      const {x,z,yaw}=car;
      f.manager.update(dt,f.state);
      const dx=car.x-x,dz=car.z-z,ds=Math.hypot(dx,dz);
      distance+=ds;
      if(ds>1e-5)assert.ok((dx*Math.cos(yaw)-dz*Math.sin(yaw))/ds>0,`backward travel at dt=${dt}, position=${x},${z}`);
    }
    assert.ok(distance>50,'car must keep driving and turning around');
  }
});

test('rerouting after passing a corner continues ahead instead of doubling back',()=>{
  const f=fixture(),net=f.m.network;
  Object.assign(f.car,{x:4.75,z:22.31,yaw:Math.PI/2,v:1.4,leaderGap:Infinity,controlGap:Infinity});
  const trip=f.m.planTrip(net,net.tileAt(4,22),[3],net.tileAt(24,21),f.car);
  assert.ok(trip,'the car can continue north and circle the block');
  f.m.continueFromHere(f.car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));
  for(let i=0;i<120;i++){
    const {x,z,yaw}=f.car;f.m.move(f.car,1/60);
    const dx=f.car.x-x,dz=f.car.z-z,ds=Math.hypot(dx,dz);
    if(ds>1e-5)assert.ok((dx*Math.cos(yaw)-dz*Math.sin(yaw))/ds>0,'rerouted car must face its direction of travel');
  }
  assert.equal(trip.steps[1].dir,3,'a missed eastbound turn requires another lap');
});

test('garage arrivals face forward from either direction at normal and low frame rates',()=>{
  for(const dir of [0,2])for(const dt of [1/60,.05]){
    const f=fixture(false,true),net=f.m.network;
    const depot=[...f.m.depots.values()][0] as any;
    const trip=f.m.planTrip(net,net.tileAt(dir===2?20:4,10),[dir],depot.tile);
    assert.ok(trip);
    assert.equal(f.m.appendDriveway(trip.path,depot,trip.steps.at(-1).dir,.9),true);
    f.m.setPath(f.car,trip.path,trip.steps.map((s:any)=>s.tile),trip.steps.map((s:any)=>s.dir));
    Object.assign(f.car,{v:0,leaderGap:Infinity,controlGap:Infinity,garage:depot.id,retiring:true,departurePlanned:true});
    f.m.place(f.car);
    for(let i=0;i<120/dt&&f.car.leaving<0;i++){
      const {x,z,yaw}=f.car;f.m.move(f.car,dt);
      const dx=f.car.x-x,dz=f.car.z-z,ds=Math.hypot(dx,dz);
      if(ds>1e-5)assert.ok((dx*Math.cos(yaw)-dz*Math.sin(yaw))/ds>0,`garage entry reversed at heading=${dir}, dt=${dt}`);
    }
    assert.ok(Math.hypot(f.car.x-depot.bayX,f.car.z-depot.bayZ)<.05);
  }
});

test('an unconnected road never gets cars, and loses those on it when it is cut off',()=>{
  const f=fixture(true);
  const street=(x:number,z:number)=>({id:`cut-${id++}`,type:BT.ROAD_STREET,position:{x,z},placedBy:'qa',placedAt:0} as PlacedBuilding);
  const island=Array.from({length:30},(_,i)=>street(15+i,30));
  const link=Array.from({length:19},(_,i)=>street(20,11+i));
  const station={id:'cut-police',type:BT.POLICE_STATION,position:{x:25,z:31},placedBy:'qa',placedAt:0} as PlacedBuilding;
  const main=f.state.buildings;
  const onIsland=()=>f.m.cars.filter((c:any)=>c.z>=30).length;
  // Only traffic is counted: the station's parking bay stays empty.
  f.m.takenStalls.set(`${station.id}#unit`,station.id);

  f.state.buildings=[...main,...island,station];
  f.manager.setMaxCars(12);
  for(let i=0;i<60*60;i++){f.manager.update(1/60,f.state);assert.equal(onIsland(),0);}
  assert.ok(f.m.cars.length>0,'the connected road keeps its traffic');
  assert.equal(f.manager.getDepotFleetStatus(station.id,f.state).hasRoadAccess,false);

  f.state.buildings=[...main,...island,...link,station];
  for(let i=0;i<180*60&&!onIsland();i++)f.manager.update(1/60,f.state);
  assert.ok(onIsland()>0,'cars use the road once it is joined up');
  assert.equal(f.manager.getDepotFleetStatus(station.id,f.state).hasRoadAccess,true);

  const riding=f.m.cars.find((c:any)=>c.z>=30);
  f.manager.setRiding(riding);
  f.state.buildings=[...main,...island,station];
  f.manager.update(1/60,f.state);
  assert.deepEqual(f.m.cars.filter((c:any)=>c.z>=30),[riding],'only the car the player rides in stays');
  f.manager.setRiding(null);f.manager.update(1/60,f.state);
  assert.equal(onIsland(),0);
});
