import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CityRoom, BuildingType as BT, ZoneDensity, S2C, createEmptyGrid, freeformRoadIdsAt, smoothTransportStroke,
  setGridBuilding, surfacePolygons, polygonsOverlap, polygonArea, type PlacedBuilding,
} from '@cityzen/shared';
class Room extends CityRoom {
  events: Array<{event:string;data:any}>=[];
  protected override broadcast(event:string,data:any){this.events.push({event,data:structuredClone(data)});}
}
function city() {
  const room=new Room('live','Live','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.unlimitedMoney=true;
  assert.ok(room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:24.5,z:15.5}]}).success);
  const paint=room.placeBuildings('owner',{type:BT.ZONE_RESIDENTIAL,density:ZoneDensity.MEDIUM,positions:[{x:8,z:14}],parcelStroke:{start:{x:8,z:14},end:{x:19,z:14},width:1.5,depth:2}});
  assert.ok(paint.success,paint.error);
  for(const [i,b] of paint.buildings.entries()){b.developmentLevel=i%3;b.developedAt=20;if(i===1)b.construction={start:100,end:1000,crewPending:true};}
  room.events=[];return room;
}
function reshape(room:Room,z=16.1) {
  const ids=freeformRoadIdsAt(room.state.buildings,{x:4.6,z:15.5});assert.ok(ids.length>10);
  return room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:smoothTransportStroke([{x:4.5,z:15.5},{x:14.5,z},{x:24.5,z:15.5}]),replaceFreeformIds:ids});
}
test('reshaping an occupied road reflows native lots live with stable identities, areas and development',()=>{
  const room=city(),prior=structuredClone(room.state.buildings.filter(b=>b.parcel));
  const result=reshape(room);assert.ok(result.success,result.error);
  const after=room.state.buildings.filter(b=>b.parcel);assert.equal(after.length,prior.length);
  assert.ok(after.some(b=>JSON.stringify(b.parcel!.boundary)!==JSON.stringify(prior.find(p=>p.id===b.id)!.parcel!.boundary)));
  for(const b of after){const before=prior.find(p=>p.id===b.id)!;const {parcel,...rest}=b;const {parcel:old,...oldRest}=before;
    assert.deepEqual(rest,oldRest);assert.equal(parcel!.area,old!.area);assert.ok(Math.abs(polygonArea(parcel!.boundary)-old!.area)<1e-8);
    assert.ok(room.state.grid.flat().some(c=>c.parcelIds?.includes(b.id)));assert.ok(!room.state.grid.flat().some(c=>c.buildingId===b.id));
    for(const other of room.state.buildings)if(other.id!==b.id)for(const shape of surfacePolygons(other))assert.equal(polygonsOverlap(parcel!.boundary,shape),false);
  }
  const batches=room.events.filter(e=>e.event===S2C.BUILDINGS_UPDATED);assert.equal(batches.length,1);
  assert.ok(batches[0].data.buildings.some((b:PlacedBuilding)=>b.parcel));
});
test('an unaffordable road edit leaves roads, lots, grid, treasury and outgoing events untouched',()=>{
  const room=city();room.unlimitedMoney=false;room.state.resources.money=0;
  const before=structuredClone(room.state);const result=reshape(room);assert.equal(result.success,false);assert.deepEqual(room.state,before);assert.deepEqual(room.events,[]);
});
test('a blocked road edit fails without partially applying property or road changes',()=>{
  const room=city(),block:PlacedBuilding={id:'block',type:BT.GOV_CITY_HALL,position:{x:13,z:16},placedAt:0,placedBy:'owner'};
  room.state.buildings.push(block);setGridBuilding(room.state.grid,block);const before=structuredClone(room.state);
  const result=reshape(room,16.5);assert.equal(result.success,false);assert.deepEqual(room.state,before);assert.deepEqual(room.events,[]);
});
test('replacement ids are validated before any city state changes',()=>{
  const room=city(),before=structuredClone(room.state);
  const result=room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4,z:15},{x:20,z:15}],replaceFreeformIds:['missing']});
  assert.equal(result.success,false);assert.deepEqual(room.state,before);assert.deepEqual(room.events,[]);
});

test('several rows of previously adapted grid lots keep shared depth boundaries during a live edit',()=>{
  const room=new Room('rows','Rows','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.unlimitedMoney=true;
  assert.ok(room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:24.5,z:15.5}]}).success);
  for(let x=7;x<21;x++)for(let z=13;z<=14;z++){const b:PlacedBuilding={id:`grid-${x}-${z}`,type:BT.ZONE_RESIDENTIAL,position:{x,z},density:ZoneDensity.MEDIUM,developmentLevel:1,placedBy:'owner',placedAt:0};room.state.buildings.push(b);setGridBuilding(room.state.grid,b);}
  delete room.state.roadLotAdaptationVersion;new CityRoom('rows','Rows','owner','Mayor',room.state);
  const lots=structuredClone(room.state.buildings.filter(b=>b.parcel));assert.ok(lots.length>10);room.events=[];
  const result=reshape(room);assert.ok(result.success,result.error);
  for(const old of lots){const b=room.state.buildings.find(b=>b.id===old.id)!;assert.equal(b.parcel!.area,old.parcel!.area);for(const other of room.state.buildings)if(other.id!==b.id)for(const shape of surfacePolygons(other))assert.equal(polygonsOverlap(b.parcel!.boundary,shape),false);}
});
