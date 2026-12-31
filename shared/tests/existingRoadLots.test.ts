import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType as BT, ZoneDensity, CityRoom, createEmptyGrid, planFreeformTransport, smoothTransportStroke,
  planExistingRoadLots, setGridBuilding, parcelCells, polygonsOverlap, polygonArea, surfacePolygons,
  getBuildingZoneLevelDef, getBuildingTotalInvestedCost, type PlacedBuilding,
} from '@cityzen/shared';
function city(curved=false) {
  const room=new CityRoom('old','Old City','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.state.resources.money=10000000;
  const path=curved?smoothTransportStroke([{x:5.5,z:15.5},{x:15.5,z:10.5},{x:25.5,z:15.5}]):[{x:4.5,z:15.5},{x:25.5,z:15.5}];
  const put=(b:PlacedBuilding)=>{room.state.buildings.push(b);setGridBuilding(room.state.grid,b);};
  for(const [i,p] of planFreeformTransport(path,BT.ROAD_STREET,40).entries())put({id:'r'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedBy:'owner',placedAt:0});
  for(let x=5;x<25;x++)for(let z=7;z<18;z++)if(!room.state.grid[x][z].buildingId)put({id:`z${x},${z}`,type:x%2?BT.ZONE_RESIDENTIAL:BT.ZONE_COMMERCIAL,position:{x,z},density:ZoneDensity.MEDIUM,developmentLevel:x%3,placedBy:'owner',placedAt:12,developedAt:29,upgradeSpend:500});
  delete room.state.roadLotAdaptationVersion;return room;
}
test('loading an old city adapts existing zoning and developed lots without changing identities, capacity or money',()=>{
  const old=city(true);
  const pending=old.state.buildings.find(b=>b.type===BT.ZONE_RESIDENTIAL&&b.developmentLevel)!;
  pending.construction={start:200,end:2000,crewPending:true};
  old.state.resources.zonePopulations=[{buildingId:pending.id,population:7,capacity:10}];
  const before=structuredClone(old.state),time=old.state.clock.gameTimeMs;
  const loaded=new CityRoom('old','Old City','owner','Mayor',old.state);
  const adapted=loaded.state.buildings.filter(b=>b.parcel);assert.ok(adapted.length>30,`${adapted.length} adapted lots`);
  assert.ok(adapted.some(b=>!b.developmentLevel));assert.ok(adapted.some(b=>b.developmentLevel));
  assert.equal(loaded.state.buildings.length,before.buildings.length);assert.equal(loaded.state.resources.money,before.resources.money);assert.equal(loaded.state.clock.gameTimeMs,time);assert.deepEqual(loaded.state.resources.zonePopulations,before.resources.zonePopulations);
  for(const b of adapted){const prior=before.buildings.find(p=>p.id===b.id)!;const {parcel,...unchanged}=b;assert.deepEqual(unchanged,prior);
    assert.ok(Math.abs(polygonArea(parcel!.boundary)-1)<1e-8);assert.equal(parcel!.area,1);
    if (b.developmentLevel) {
      assert.equal(getBuildingZoneLevelDef(b).populationCapacity,getBuildingZoneLevelDef(prior).populationCapacity);
      assert.equal(getBuildingZoneLevelDef(b).jobs,getBuildingZoneLevelDef(prior).jobs);
    }
    assert.equal(getBuildingTotalInvestedCost(b),getBuildingTotalInvestedCost(prior));
    assert.ok(parcelCells(parcel!.boundary,40).every(p=>loaded.state.grid[p.x][p.z].parcelIds?.includes(b.id)));
    assert.ok(!loaded.state.grid.flat().some(c=>c.buildingId===b.id));
  }
});
test('curved neighbourhood conversion never overlaps an unchanged property, road or another converted lot',()=>{
  const room=city(true),planned=planExistingRoadLots(room.state),map=new Map(planned.map(p=>[p.buildingId,p.parcel]));assert.ok(planned.length>30);
  const snapshot=JSON.stringify(room.state);assert.deepEqual(planExistingRoadLots(room.state),planned);assert.equal(JSON.stringify(room.state),snapshot);
  for(const p of planned)for(const other of room.state.buildings){if(other.id===p.buildingId)continue;const shape=map.get(other.id);
    for(const polygon of shape?[shape.boundary]:surfacePolygons(other))assert.equal(polygonsOverlap(p.parcel.boundary,polygon),false,`${p.buildingId} overlaps ${other.id}`);
  }
});
test('adaptation runs once on old saves; later grid zoning and existing native boundaries survive reloading',()=>{
  const first=city(),loaded=new CityRoom('old','Old City','owner','Mayor',first.state);assert.equal(loaded.state.roadLotAdaptationVersion,1);
  const before=structuredClone(loaded.state);
  const again=new CityRoom('old','Old City','owner','Mayor',loaded.state);assert.deepEqual(again.state,before);
  const grid:PlacedBuilding={id:'explicit-grid',type:BT.ZONE_RESIDENTIAL,position:{x:28,z:14},density:ZoneDensity.LOW,developmentLevel:0,placedAt:0,placedBy:'owner'};
  again.state.buildings.push(grid);setGridBuilding(again.state.grid,grid);
  const third=new CityRoom('old','Old City','owner','Mayor',again.state);assert.equal(third.state.buildings.find(b=>b.id===grid.id)?.parcel,undefined);
});
test('drawing a freeform road adapts the existing neighbouring lot in the same authoritative operation',()=>{
  const room=new CityRoom('new','New City','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];room.unlimitedMoney=true;
  const lot:PlacedBuilding={id:'home',type:BT.ZONE_RESIDENTIAL,position:{x:10,z:14},density:ZoneDensity.LOW,developmentLevel:2,placedBy:'owner',placedAt:4,developedAt:10};
  room.state.buildings.push(lot);setGridBuilding(room.state.grid,lot);const original=structuredClone(lot);
  const result=room.placeBuildings('owner',{type:BT.ROAD_STREET,positions:[{x:4,z:15}],freeformPath:[{x:4.5,z:15.5},{x:20.5,z:15.5}]});assert.ok(result.success,result.error);
  assert.ok(lot.parcel);const {parcel,...rest}=lot;assert.deepEqual(rest,original);assert.equal(parcel!.area,1);
});
test('tile-only cities and blocked lots remain intact',()=>{
  const room=new CityRoom('empty','Empty','owner','Mayor');room.state.grid=createEmptyGrid(40);room.state.buildings=[];
  const b:PlacedBuilding={id:'grid',type:BT.ZONE_RESIDENTIAL,position:{x:10,z:14},placedBy:'owner',placedAt:0};room.state.buildings.push(b);setGridBuilding(room.state.grid,b);
  assert.deepEqual(planExistingRoadLots(room.state),[]);
  const full=city(true);for(const column of full.state.grid)for(const cell of column)cell.terrain='water';assert.deepEqual(planExistingRoadLots(full.state),[]);
});
