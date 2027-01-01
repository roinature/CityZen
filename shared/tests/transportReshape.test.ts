import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, BuildingType as BT, createEmptyGrid, freeformRoadIdsAt, planTransportReshape, transportTopology, applyBuildingChanges, S2C } from '@cityzen/shared';
class Room extends CityRoom {
  events: {event:string;data:any}[]=[];
  protected override broadcast(event:string,data:any){this.events.push({event,data:structuredClone(data)});}
}
function city(){const r=new Room('junction','Junction','owner','Mayor');r.state.grid=createEmptyGrid(40);r.state.buildings=[];r.unlimitedMoney=true;return r;}
function draw(r:Room,type:BT,path:{x:number;z:number}[],replaceFreeformIds?:string[]){
  const result=r.placeBuildings('owner',{type,positions:[{x:Math.floor(path[0].x),z:Math.floor(path[0].z)}],freeformPath:path,replaceFreeformIds});
  assert.ok(result.success,result.error);for(const b of r.state.buildings)delete b.construction;return result;
}
for(const type of [BT.ROAD_STREET,BT.RAIL_TRACK]) {
  test(`${type}: shared junction retains the untouched branch and publishes one atomic update`,()=>{
    const r=city();draw(r,type,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r,type,[{x:17.5,z:5.5},{x:17.5,z:26.5}]);
    const before=structuredClone(r.state),ids=freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5},type===BT.RAIL_TRACK);
    assert.ok(ids.length>20);r.events=[];
    draw(r,type,[{x:4.5,z:15.5},{x:17.5,z:17.2},{x:30.5,z:15.5}],ids);
    const shared=r.state.buildings.filter(b=>before.buildings.some(p=>p.id===b.id&&p.freeformSegments?.some(s=>s.a.x===17.5&&s.b.x===17.5)));
    assert.ok(shared.length>15);assert.ok(shared.every(b=>!b.freeformSegments!.some(s=>s.a.z===15.5&&s.b.z===15.5)), 'retained junction contains no stale edited arm');
    const junctions=transportTopology(r.state.buildings).junctions;
    assert.ok(junctions.some(j=>Math.abs(j.point.x-17.5)<1e-5&&Math.abs(j.point.z-17.2)<1e-5));
    assert.equal(r.events.length,1);const e=r.events[0];assert.equal(e.event,S2C.BUILDINGS_UPDATED);assert.ok(e.data.removedIds.length>15);
    const replica=applyBuildingChanges(before.grid,before.buildings,e.data.buildings,e.data.removedIds);
    // Construction completion in this fixture happens after the event.
    for(const b of replica)delete b.construction;
    assert.deepEqual(replica,r.state.buildings);assert.deepEqual(before.grid,r.state.grid);
  });
  test(`${type}: terminal branches remain pinned while reshaping their trunk`,()=>{
    const r=city();draw(r,type,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r,type,[{x:17.5,z:5.5},{x:17.5,z:15.5}]);
    const ids=freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5},type===BT.RAIL_TRACK);
    const path=[{x:4.5,z:16.5},{x:17.5,z:17.5},{x:30.5,z:16.5}];
    const plan=planTransportReshape(r.state.buildings,type,path,ids);assert.equal(plan.reason,undefined);
    assert.ok(plan.anchors.some(p=>Math.hypot(p.x-17.5,p.z-15.5)<1e-6));
    draw(r,type,path,ids);
    assert.ok(transportTopology(r.state.buildings).junctions.some(j=>Math.hypot(j.point.x-17.5,j.point.z-15.5)<1e-6));
  });
}
test('crossings reflect actual centreline intersections and ignore nearby parallel ribbons',()=>{
  const r=city();draw(r,BT.ROAD_STREET,[{x:4.5,z:15.2},{x:30.5,z:15.2}]);draw(r,BT.RAIL_TRACK,[{x:4.5,z:15.8},{x:30.5,z:15.8}]);
  assert.equal(transportTopology(r.state.buildings).crossings.length,0);
  const r2=city();draw(r2,BT.ROAD_STREET,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r2,BT.RAIL_TRACK,[{x:17.5,z:5.5},{x:17.5,z:26.5}]);
  const old=transportTopology(r2.state.buildings).crossings;assert.equal(old.length,1);
  draw(r2,BT.ROAD_STREET,[{x:4.5,z:17.5},{x:30.5,z:17.5}],freeformRoadIdsAt(r2.state.buildings,{x:4.5,z:15.5}));
  const next=transportTopology(r2.state.buildings).crossings;assert.equal(next.length,1);assert.ok(Math.abs(next[0].point.z-17.5)<1e-6);
  assert.ok(!next[0].cells.includes('17,15'));
});
test('tiled end approaches remain connected',()=>{
  const r=city();draw(r,BT.ROAD_STREET,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);
  assert.ok(r.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:3,z:15}]}).success);
  const ids=freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5});
  const plan=planTransportReshape(r.state.buildings,BT.ROAD_STREET,[{x:4.5,z:16.5},{x:30.5,z:16.5}],ids);
  assert.ok(plan.anchors.some(p=>p.x===4.5&&p.z===15.5));assert.deepEqual(plan.path[0],{x:4.5,z:15.5});
  draw(r,BT.ROAD_STREET,[{x:4.5,z:16.5},{x:30.5,z:16.5}],ids);
  assert.ok(r.state.buildings.some(b=>!b.freeformSegments&&b.position.x===3&&b.position.z===15));
});
test('a reshape too far from an existing branch leaves the city and events untouched',()=>{
  const r=city();draw(r,BT.ROAD_STREET,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r,BT.ROAD_STREET,[{x:17.5,z:5.5},{x:17.5,z:15.5}]);
  const ids=freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5}),before=structuredClone(r.state);r.events=[];
  const result=r.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:6,z:22},{x:30.5,z:22}],replaceFreeformIds:ids});
  assert.equal(result.success,false);assert.deepEqual(r.state,before);assert.deepEqual(r.events,[]);
});
