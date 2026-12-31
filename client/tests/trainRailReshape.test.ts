import {registerHooks} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BuildingType as BT,CityRoom,CELL_SIZE,createEmptyGrid,setGridBuilding,freeformRoadIdsAt,planFreeformTransport,smoothTransportStroke} from '@cityzen/shared';
registerHooks({resolve(s,c,next){
  if(s==='./Class47Train.js'&&c.parentURL?.includes('/client/src/world/TrainManager'))return {url:new URL('./stubs/Class47Train.ts',import.meta.url).href,shortCircuit:true};
  if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/client/src/'))return next(s.slice(0,-3)+'.ts',c);return next(s,c);
}});
(globalThis as any).document??={createElement:()=>({width:0,height:0,getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const {TrainManager}=await import('../src/world/TrainManager.ts');
const {projectOnFreeform}=await import('../src/world/FreeformNetwork.ts');
function fixture(west=false,electric=false){
  const room=new CityRoom('rail-edit','Rail edit','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.unlimitedMoney=true;
  const type=electric?BT.RAIL_ELECTRIFIED:BT.RAIL_TRACK;
  assert.ok(room.placeBuildings('owner',{type,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:32.5,z:15.5}]}).success);
  for(const b of room.state.buildings)delete b.construction;
  const manager=new TrainManager(new THREE.Scene()),m=manager as any;m.class47Status='ready';m.modelStatus='failed';manager.setMaxTrains(0);m.syncNetwork(room.state);
  const net=m.network,a={tile:net.tileAt(west?32:4,15),buildingId:null,type:null,inDir:west?2:0},b={tile:net.tileAt(west?4:32,15),buildingId:null,type:null,inDir:west?0:2};
  const train=m.launch('express',net,a,b,'class47');assert.ok(train);m.trains=[train];train.s=12;train.v=1.2;train.age=2;train.phase='running';m.positionCars(train);
  return {room,manager,m,train,type};
}
function edit(f:ReturnType<typeof fixture>,z=16.15,complete=true){
  const ids=freeformRoadIdsAt(f.room.state.buildings,{x:4.6,z:15.5},true);assert.ok(ids.length>10);
  const result=f.room.placeBuildings('owner',{type:f.type,positions:[{x:4,z:15}],replaceFreeformIds:ids,freeformPath:smoothTransportStroke([{x:4.5,z:15.5},{x:18.5,z},{x:32.5,z:15.5}])});assert.ok(result.success,result.error);
  if(complete)for(const b of f.room.state.buildings)delete b.construction;
}
const pose=(f:ReturnType<typeof fixture>)=>f.train.cars.map((c:any)=>({mesh:c.mesh,x:c.mesh.position.x/CELL_SIZE,z:c.mesh.position.z/CELL_SIZE,yaw:(()=>{const v=new THREE.Vector3(1,0,0).applyQuaternion(c.mesh.quaternion);return Math.atan2(-v.z,v.x);})()}));
function observe(f:ReturnType<typeof fixture>,seconds=6,dt=1/60){
  const meshes=f.train.cars.map((c:any)=>c.mesh),id=f.train.id;let travel=0;
  for(let i=0;i<seconds/dt;i++){
    const before=pose(f);f.manager.update(dt,f.room.state);assert.ok(f.m.trains.includes(f.train),'formation remains present');assert.equal(f.train.id,id);assert.equal(f.train.leaving,-1);
    pose(f).forEach((p:any,j:number)=>{assert.equal(p.mesh,meshes[j]);assert.equal(p.mesh.visible,true);assert.equal(p.mesh.scale.y,CELL_SIZE);
      const old=before[j],ds=Math.hypot(p.x-old.x,p.z-old.z),turn=Math.abs(Math.atan2(Math.sin(p.yaw-old.yaw),Math.cos(p.yaw-old.yaw)));
      assert.ok(ds<.18,`carriage ${j} jumped ${ds}`);assert.ok(turn<.3,`carriage ${j} yaw jumped ${turn}`);if(j===0)travel+=ds;
      if(ds>1e-6)assert.ok(((p.x-old.x)*Math.cos(old.yaw)-(p.z-old.z)*Math.sin(old.yaw))/ds>.65,'carriage moves forward');
    });
  }
  return travel;
}
test('a rail reshape keeps every carriage in place at the edit and merges smoothly in both directions',()=>{
  for(const west of [false,true])for(const dt of [1/60,.05]){
    const f=fixture(west),before=pose(f),v=f.train.v;edit(f);f.manager.update(0,f.room.state);const after=pose(f);
    before.forEach((p:any,i:number)=>{assert.ok(Math.hypot(p.x-after[i].x,p.z-after[i].z)<1e-9);assert.ok(Math.abs(p.yaw-after[i].yaw)<1e-9);});
    assert.equal(f.train.v,v);assert.equal(f.train.railEditPending,false);assert.ok(observe(f,6,dt)>4);
    for(const p of pose(f)){const q=projectOnFreeform(p,f.room.state.buildings.flatMap(b=>b.freeformSegments??[]));assert.ok(q&&Math.abs(q.distance-.2)<.035,'all coaches follow the new track');}
  }
});
test('a whole formation remains visible during construction and resumes without respawning',()=>{
  const f=fixture(),before=pose(f);edit(f,16.15,false);assert.equal(observe(f,2),0);assert.equal(f.train.railEditPending,true);
  assert.equal(f.manager.getCarHulls().length,4,'waiting coaches remain physical obstacles');
  before.forEach((p:any,i:number)=>assert.ok(Math.hypot(p.x-pose(f)[i].x,p.z-pose(f)[i].z)<1e-9));
  for(const b of f.room.state.buildings)delete b.construction;assert.ok(observe(f)>4);assert.equal(f.train.railEditPending,false);
});
test('repeated rail reshapes retain the already occupied carriage trail',()=>{
  const f=fixture();for(const z of [16.15,15.1,16.2]){edit(f,z);observe(f,.45);}assert.ok(observe(f)>4);
});
test('electric trains wait rather than taking a replacement without overhead wires',()=>{
  const f=fixture(false,true);f.train.commuterModel='old-tram';edit(f);
  const electrified=f.room.state.buildings;f.room.state.buildings=electrified.map(b=>({...b,type:BT.RAIL_TRACK}));assert.equal(observe(f,1),0);assert.equal(f.train.railEditPending,true);
  f.room.state.buildings=electrified;assert.ok(observe(f)>4);assert.equal(f.train.railEditPending,false);
});
test('unchanged rails preserve their current path after unrelated road edits',()=>{
  const f=fixture(),path=f.train.path;f.room.state.buildings=[...f.room.state.buildings,{id:'road',type:BT.ROAD_STREET,position:{x:20,z:25},placedAt:0,placedBy:'owner'}];f.manager.update(0,f.room.state);assert.equal(f.train.path,path);
});
test('removing all freeform track holds the train in view instead of fading it away',()=>{
  const f=fixture();f.room.state.buildings=[];assert.equal(observe(f,2),0);assert.equal(f.train.railEditPending,true);assert.equal(f.manager.getCarHulls().length,4);
});
test('rail reshape requests cannot replace roads or change their grid ownership',()=>{
  const f=fixture(),snapshot=structuredClone(f.room.state);const id=f.room.state.buildings[0].id;
  const result=f.room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:32.5,z:15.5}],replaceFreeformIds:[id]});assert.equal(result.success,false);assert.deepEqual(f.room.state,snapshot);
});

test('reflow does not rewind the progress reported to a neighbouring town',()=>{
  const f=fixture(),before=f.train.s+(f.train.railProgressOffset??0);edit(f);f.manager.update(0,f.room.state);
  assert.ok(Math.abs(f.train.s+(f.train.railProgressOffset??0)-before)<1e-9);
  const progress=f.train.s+(f.train.railProgressOffset??0);observe(f,1);assert.ok(f.train.s+(f.train.railProgressOffset??0)>progress);
});
test('geometry updates under unchanged track ids still rebuild the driving path',()=>{
  const f=fixture(),before=f.train.path;
  f.room.state.buildings=f.room.state.buildings.map(b=>({...b,freeformSegments:b.freeformSegments!.map(s=>({...s,a:{x:s.a.x,z:s.a.z+.02},b:{x:s.b.x,z:s.b.z+.02}}))}));
  f.manager.update(0,f.room.state);assert.notEqual(f.train.path,before);assert.equal(f.train.railEditPending,false);assert.ok(observe(f)>4);
});
test('opposing formations keep their coaches and track separation through a reshape',()=>{
  const f=fixture(),net=f.m.network;
  const second=f.m.launch('express',net,{tile:net.tileAt(32,15),buildingId:null,type:null,inDir:2},{tile:net.tileAt(4,15),buildingId:null,type:null,inDir:0},'class47');assert.ok(second);
  second.s=8;second.v=1.2;second.age=2;second.phase='running';f.m.positionCars(second);f.m.trains.push(second);edit(f);
  for(let i=0;i<360;i++){
    f.manager.update(1/60,f.room.state);assert.equal(f.m.trains.length,2);assert.equal(f.train.leaving,-1);assert.equal(second.leaving,-1);
    for(const a of f.train.cars)for(const b of second.cars)assert.ok(a.mesh.position.distanceTo(b.mesh.position)/CELL_SIZE>.28,'opposing coaches must stay apart');
  }
});

test('a train boarding at its terminus keeps every coach and its station call while nearby rails change',()=>{
  const f=fixture();
  const station={id:'station',type:BT.TRANS_TRAIN_STATION,position:{x:32,z:15},orientation:'EW' as const,placedBy:'owner',placedAt:0};
  f.room.state.buildings.push(station);f.m.syncNetwork(f.room.state);
  const stop=f.m.network.stopByBuildingId.get(station.id);assert.ok(stop);
  const steps=f.m.network.findRoute(f.m.network.tileAt(4,15),[0],stop.centerTile);assert.ok(steps);
  f.train.path=f.m.buildLeg('express',f.m.network,steps,{});f.train.s=f.train.path.length;f.train.destTile=stop.centerTile;
  f.train.destBuildingId=station.id;f.train.destIsEdge=false;f.train.phase='boarding';f.train.dwell=4;f.train.dwellAt=station.id;f.train.v=0;f.m.positionCars(f.train);
  const before=pose(f),ids=f.room.state.buildings.filter(b=>b.freeformSegments).map(b=>b.id);
  const edited=planFreeformTransport(smoothTransportStroke([{x:4.5,z:15.5},{x:18,z:16.15},{x:31.5,z:15.5}]),BT.RAIL_TRACK,40).map((p,i)=>({id:'station-edit'+i,type:BT.RAIL_TRACK,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0}));
  f.room.state.buildings=[station,...edited];f.manager.update(0,f.room.state);
  assert.equal(f.train.leaving,-1);assert.equal(f.train.phase,'boarding');assert.equal(f.train.dwellAt,station.id);assert.equal(f.train.dwell,4);assert.equal(f.train.railEditPending,false);
  pose(f).forEach((p:any,i:number)=>assert.ok(Math.hypot(p.x-before[i].x,p.z-before[i].z)<1e-9));
});

test('an old crossing remains closed until the retained carriage trail clears it',()=>{
  const f=fixture();
  for(let z=13;z<=19;z++){const road={id:`crossing-road-${z}`,type:BT.ROAD_STREET,position:{x:13,z},placedAt:0,placedBy:'owner'};f.room.state.buildings.push(road);setGridBuilding(f.room.state.grid,road);}
  f.manager.update(0,f.room.state);assert.equal(f.manager.isCrossingClosed(13,15),true);
  edit(f,18.5);f.manager.update(0,f.room.state);
  assert.equal(f.m.network.crossings.has('13,15'),false,'edited rail no longer runs over the old crossing');
  assert.equal(f.manager.isCrossingClosed(13,15),true,'coaches still occupying the old crossing keep cars stopped');
  observe(f,8);assert.equal(f.manager.isCrossingClosed(13,15),false);
});

test('a nonuniform formation keeps its individual carriage offsets through a reshape',()=>{
  const f=fixture(),offsets=[0,.71,1.55,2.4];f.train.carOffsets=offsets;f.m.positionCars(f.train);const before=pose(f);
  edit(f);f.manager.update(0,f.room.state);assert.equal(f.train.carOffsets,offsets);
  pose(f).forEach((p:any,i:number)=>assert.ok(Math.hypot(p.x-before[i].x,p.z-before[i].z)<1e-9));assert.ok(observe(f)>4);
});
test('trains already on a curved line keep a continuous carriage trail when the bend changes',()=>{
  for(const reverse of [false,true]){
    const f=fixture(),arc=Array.from({length:45},(_,i)=>{const a=-2.65+i/44*2.15;return{x:18+Math.cos(a)*9,z:19+Math.sin(a)*9};});
    const make=(points:typeof arc,prefix:string)=>planFreeformTransport(points,BT.RAIL_TRACK,40).map((p,i)=>({id:prefix+i,type:BT.RAIL_TRACK,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0}));
    f.room.state.buildings=make(arc,'curve-');f.m.syncNetwork(f.room.state);const net=f.m.network;
    const start=reverse?arc.at(-1)!:arc[0],end=reverse?arc[0]:arc.at(-1)!;
    const destination=net.tileAt(Math.floor(end.x),Math.floor(end.z)),steps=net.findRoute(net.tileAt(Math.floor(start.x),Math.floor(start.z)),[0,1,2,3],destination);assert.ok(steps);
    f.train.path=f.m.buildLeg('express',net,steps,{});f.train.s=f.train.path.length*.3;f.train.destTile=destination;f.train.destIsEdge=false;f.train.lastHeadingDir=steps.at(-1).dir;
    f.train.railEditPending=false;f.train.railMergeEnd=undefined;f.train.leg={steps,target:{tile:destination,buildingId:null,type:null,inDir:null},prefix:null,base:{}};f.m.positionCars(f.train);
    const before=pose(f);f.room.state.buildings=make(arc.map((p,i)=>({x:p.x,z:p.z+.5*Math.sin(i/44*Math.PI)})),'edited-curve-');f.manager.update(0,f.room.state);
    pose(f).forEach((p:any,i:number)=>assert.ok(Math.hypot(p.x-before[i].x,p.z-before[i].z)<1e-9));assert.ok(observe(f,5)>3);
  }
});
