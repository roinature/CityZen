import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType as BT, ZoneDensity, CityRoom, createEmptyGrid, planFreeformTransport, smoothTransportStroke,
  planRoadParcels, quoteRoadParcels, parcelCells, parcelAt, polygonArea, polygonUnionArea, polygonsOverlap,
  rectanglePolygon, simplePolygon, sampleParcel, setGridBuilding, clearGridBuilding, normalizeGridSlots,
  getBuildingZoneLevelDef, getZoneLevelDef, summarizeZoning, canPlaceBuilding, surfacePolygons, parcelRoadAccess,
  type PlacedBuilding, type Position, type ParcelStroke,
} from '@cityzen/shared';
const stroke: ParcelStroke = { start:{x:5,z:14}, end:{x:22,z:14}, width:1.5, depth:2 };
function roomWithRoad(curved = false) {
  const room=new CityRoom('p','Parcel City','owner','Mayor'); room.state.grid=createEmptyGrid(40); room.state.buildings=[]; room.state.resources.money=10000000;
  const path=curved ? smoothTransportStroke([{x:4.5,z:15.5},{x:14.5,z:10.5},{x:25.5,z:15.5}]) : [{x:4.5,z:15.5},{x:25.5,z:15.5}];
  for(const [i,p] of planFreeformTransport(path,BT.ROAD_STREET,40).entries()) {
    const b:PlacedBuilding={id:'r'+i,type:BT.ROAD_STREET,position:p.position,orientation:'EW',placedBy:'owner',placedAt:0,freeformSegments:p.segments};
    room.state.buildings.push(b);setGridBuilding(room.state.grid,b);
  }
  return room;
}
const paint=(room:CityRoom,s=stroke,type=BT.ZONE_RESIDENTIAL,density=ZoneDensity.MEDIUM)=>room.placeBuildings('owner',{type,density,positions:[{x:5,z:14}],parcelStroke:s});

test('polygon overlap distinguishes shared boundaries, partial overlap and containment',()=>{
  const a=rectanglePolygon(0,0,2,2),b=rectanglePolygon(2,0,2,2);
  assert.equal(polygonsOverlap(a,b),false);assert.equal(polygonsOverlap(a,a),true);
  assert.equal(polygonsOverlap(a,rectanglePolygon(1,0,2,2)),true);
  assert.equal(polygonsOverlap(a,rectanglePolygon(.5,.5,.5,.5)),true);
  assert.equal(polygonUnionArea([a,b]),8);assert.equal(polygonUnionArea([a,a]),4);
  assert.equal(polygonUnionArea([a,rectanglePolygon(1,0,2,2)]),6);
});
test('lots use arc distances and curved boundaries with shared edges on both sides',()=>{
  const room=roomWithRoad(true);
  for(const z of [10,14]) {
    const parcels=planRoadParcels(room.state.buildings,{...stroke,start:{x:7,z},end:{x:22,z}},40);
    assert.ok(parcels.length>5);
    for(const p of parcels) { assert.equal(simplePolygon(p.boundary),true); assert.ok(p.area>0);assert.equal(p.area,polygonArea(p.boundary)); assert.ok(parcelRoadAccess(room.state,p)); }
    for(let i=0;i<parcels.length;i++)for(let j=i+1;j<parcels.length;j++)assert.equal(polygonsOverlap(parcels[i].boundary,parcels[j].boundary),false);
    assert.ok(parcels.some(p=>Math.abs(p.area-p.width*p.depth)>.05),'inside and outside have different actual area');
  }
});
test('host creates authoritative polygons and scales cost, capacity and land totals by true area',()=>{
  const room=roomWithRoad(true),q=quoteRoadParcels(room.state,stroke,BT.ZONE_RESIDENTIAL);
  assert.ok(q.valid,q.reason);const money=room.state.resources.money,result=paint(room);assert.ok(result.success,result.error);
  assert.equal(money-room.state.resources.money,q.cost);assert.equal(result.buildings.length,q.entries.length);
  const area=result.buildings.reduce((a,b)=>a+b.parcel!.area,0);
  assert.ok(Math.abs(summarizeZoning(room.state).residential-area)<1e-8);
  for(const b of result.buildings){assert.ok(b.parcel); assert.equal(b.developmentLevel,0);b.developmentLevel=2;
    assert.equal(getBuildingZoneLevelDef(b).populationCapacity,Math.floor(getZoneLevelDef(BT.ZONE_RESIDENTIAL,ZoneDensity.MEDIUM,2).populationCapacity*b.parcel.area));
    assert.equal(parcelAt(room.state.buildings,b.parcel.centre)?.id,b.id);
    for(const p of parcelCells(b.parcel.boundary,40))assert.ok(room.state.grid[p.x][p.z].parcelIds?.includes(b.id));
  }
});
test('two lots may share an index cell without sharing land, and demolition removes only the named lot',()=>{
  const room=roomWithRoad();const result=paint(room);assert.ok(result.success);
  const cells=room.state.grid.flat().filter(c=>(c.parcelIds?.length??0)>1);assert.ok(cells.length);
  const ids=cells[0].parcelIds!, a=room.state.buildings.find(b=>b.id===ids[0])!, b=room.state.buildings.find(b=>b.id===ids[1])!;
  assert.equal(polygonsOverlap(a.parcel!.boundary,b.parcel!.boundary),false);
  const index=parcelCells(a.parcel!.boundary,40).find(p=>room.state.grid[p.x][p.z].parcelIds?.includes(b.id))!;
  assert.ok(room.demolishBuilding(index,'surface',a.id).success);
  assert.ok(room.state.buildings.some(x=>x.id===b.id));assert.ok(room.state.grid[index.x][index.z].parcelIds?.includes(b.id));
  assert.ok(!room.state.grid.flat().some(c=>c.parcelIds?.includes(a.id)));
});
test('road ribbons and lots coexist in a coarse cell but real geometry blocks new construction',()=>{
  const room=roomWithRoad(true);const result=paint(room);assert.ok(result.success);
  assert.ok(room.state.grid.flat().some(c=>c.parcelIds?.length&&c.buildingId));
  const b=result.buildings[0],p=parcelCells(b.parcel!.boundary,40).find(p=>!room.state.grid[p.x][p.z].buildingId)!;
  assert.equal(canPlaceBuilding(room.state.grid,p,BT.ROAD_DIRT,room.state.resources,true,room.state.buildings).valid,false);
  const road=room.state.buildings.find(b=>b.freeformSegments&&parcelCells(b.freeformSegments.map(s=>s.a),40).length>0) ?? room.state.buildings[0];
  assert.equal(canPlaceBuilding(room.state.grid,road.position,road.type,room.state.resources,true,room.state.buildings,undefined,'EW',road.id,undefined,undefined,surfacePolygons(road)).valid,true);
});
test('rezoning preserves property boundaries and duplicate strokes do not charge or duplicate lots',()=>{
  const room=roomWithRoad();const result=paint(room);assert.ok(result.success);const money=room.state.resources.money,ids=result.buildings.map(b=>b.id),shapes=result.buildings.map(b=>JSON.stringify(b.parcel));
  assert.ok(paint(room).success);assert.equal(room.state.resources.money,money);
  const changed=paint(room,stroke,BT.ZONE_COMMERCIAL,ZoneDensity.HIGH);assert.ok(changed.success);
  assert.deepEqual(changed.buildings.map(b=>b.id),ids);assert.deepEqual(changed.buildings.map(b=>JSON.stringify(b.parcel)),shapes);
  assert.ok(changed.buildings.every(b=>b.type===BT.ZONE_COMMERCIAL));
});
test('water, tight bends, existing occupied sites and insufficient funds cannot mutate the city',()=>{
  const room=roomWithRoad(),q=quoteRoadParcels(room.state,stroke,BT.ZONE_RESIDENTIAL);assert.ok(q.valid);
  for(const e of q.entries)for(const p of parcelCells(e.parcel.boundary,40))room.state.grid[p.x][p.z].terrain='water';
  const before=JSON.stringify(room.state.buildings);assert.equal(paint(room).success,false);assert.equal(JSON.stringify(room.state.buildings),before);
  const poor=roomWithRoad();poor.state.resources.money=0;assert.equal(paint(poor).success,false);assert.ok(poor.state.buildings.every(b=>!b.parcel));
});
test('saved boundaries rebuild the spatial index and stay fixed if the road is removed',()=>{
  const room=roomWithRoad(true),result=paint(room);assert.ok(result.success);
  const saved=JSON.parse(JSON.stringify(room.state.buildings)) as PlacedBuilding[], grid=createEmptyGrid(40);
  for(const b of saved)if(!b.parcel)setGridBuilding(grid,b);
  normalizeGridSlots(grid,saved);
  for(const b of saved.filter(b=>b.parcel))assert.ok(parcelCells(b.parcel!.boundary,40).every(p=>grid[p.x][p.z].parcelIds?.includes(b.id)));
  const lot=saved.find(b=>b.parcel)!;const access=parcelRoadAccess({buildings:saved},lot.parcel!);assert.ok(access);
  const original=JSON.stringify(lot.parcel);
  const empty=saved.filter(b=>!b.freeformSegments);
  assert.equal(parcelRoadAccess({buildings:empty},lot.parcel!),undefined);assert.equal(JSON.stringify(lot.parcel),original);
  clearGridBuilding(grid,lot);assert.ok(grid.flat().every(c=>!c.parcelIds?.includes(lot.id)));
});
