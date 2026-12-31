import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, ZoneDensity, planFreeformTransport, planRoadParcels, pointInPolygon, buildHeightField, type PlacedBuilding } from '@cityzen/shared';
registerHooks({resolve(specifier,context,nextResolve){
  if(specifier.startsWith('.')&&specifier.endsWith('.js')&&context.parentURL?.includes('/client/src/'))return nextResolve(specifier.slice(0,-3)+'.ts',context);
  return nextResolve(specifier,context);
}});
const {CityBuildings}=await import('../src/world/CityBuildings.ts');
const {TownImpostor}=await import('../src/world/TownImpostor.ts');
const {CITY_STYLES}=await import('../src/world/CityStyle.ts');
const {indexRoads}=await import('../src/world/RoadSurface.ts');
const {parcelPoint,parcelNormal}=await import('../src/world/ParcelFrontage.ts');
const {RoadNetwork}=await import('../src/world/traffic/RoadNetwork.ts');
function town(){
  const arc=Array.from({length:40},(_,i)=>{const a=-Math.PI*.85+i/39*Math.PI*.7;return {x:15+Math.cos(a)*9,z:19+Math.sin(a)*9};});
  const roads:PlacedBuilding[]=planFreeformTransport(arc,BT.ROAD_STREET,40).map((p,i)=>({id:'r'+i,type:BT.ROAD_STREET,position:p.position,freeformSegments:p.segments,placedBy:'p',placedAt:0}));
  const lots:PlacedBuilding[]=planRoadParcels(roads,{start:{x:8,z:9},end:{x:22,z:9},width:1.5,depth:2},40).map((p,i)=>({id:'p'+i,type:BT.ZONE_COMMERCIAL,density:ZoneDensity.HIGH,developmentLevel:1,position:{x:Math.floor(p.centre.x),z:Math.floor(p.centre.z)},placedAt:0,placedBy:'p',parcel:p}));
  return {roads,lots,all:[...roads,...lots]};
}
test('authored building points and door normals map into the curved ownership boundary',()=>{
  const {lots}=town();assert.ok(lots.length>5);
  for(const b of lots){const f={parcel:b.parcel!,...b.position,w:b.parcel!.width,d:b.parcel!.depth};
    for(let u=0;u<=1;u+=.1)for(let v=0;v<=1;v+=.1){const p=parcelPoint({x:f.x+u*f.w,z:f.z+v*f.d},f);assert.equal(pointInPolygon(p,f.parcel.boundary),true);}
    const at={x:f.x+f.w/2,z:f.z+f.d},normal=parcelNormal(at,{x:0,z:1},f);assert.ok(Number.isFinite(normal.x));assert.ok(Math.abs(Math.hypot(normal.x,normal.z)-1)<1e-7);
  }
});
test('every parcel renders independently and can rebuild, change level and clear without stale geometry',()=>{
  const {all,lots}=town(),city=new CityBuildings(),roadMap=indexRoads(all),options={style:CITY_STYLES.classic,skyline:1,featuredApartment:false};
  city.rebuild(all,roadMap,options);city.update(2);
  assert.equal(new Set(city.getMassing().flatMap(m=>m.parcelFrame ? [m.parcelFrame.parcel] : [])).size,lots.length);
  assert.ok(city.group.children.some(m=>m.name.endsWith(':road-parcel')));
  for(const obstacle of city.getFootprints().filter(o=>o.polygon&&!o.walkable))assert.ok(obstacle.polygon!.length>=64);
  city.rebuild(all,roadMap,options);city.highlightZones(true);city.rebuild(all,roadMap,options);
  lots[0].developmentLevel=2;city.rebuild(all,roadMap,options);
  const impostor=new TownImpostor(city.getMassing(),[],city.nightUniform,0x888888);assert.ok(impostor.group.children.some(m=>m instanceof THREE.InstancedMesh&&m.geometry.hasAttribute('parcelFrame')));impostor.dispose();
  city.rebuild([],new Map(),options);assert.equal(city.getFootprints().length,0);city.clear();
});
test('parcel traffic endpoints are the actual frontage road rather than the index anchor neighbours',()=>{
  const {all,lots}=town(),net=new RoadNetwork(all,40);assert.ok(lots.length);
  const expected=new Set(lots.map(b=>net.tileAt(Math.floor(b.parcel!.access.x),Math.floor(b.parcel!.access.z))).filter(Boolean));
  for(const t of expected)if(t?.connected&&t.links)assert.ok(net.endpoints.includes(t));
});
