import {registerHooks} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {CityRoom,BuildingType as BT,createEmptyGrid,freeformRoadIdsAt,transportTopology} from '@cityzen/shared';
registerHooks({resolve(s,c,n){return n(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/client/src/')?s.slice(0,-3)+'.ts':s,c);}});
const {RoadNetwork}=await import('../src/world/traffic/RoadNetwork.ts');
const {RailNetwork}=await import('../src/world/RailNetwork.ts');
const {RailSurface}=await import('../src/world/RailSurface.ts');
const {CITY_STYLES}=await import('../src/world/CityStyle.ts');
function city(){const r=new CityRoom('j','j','owner','Mayor');r.state.grid=createEmptyGrid(40);r.state.buildings=[];r.unlimitedMoney=true;return r;}
function draw(r:CityRoom,type:BT,path:{x:number;z:number}[],ids?:string[]){const result=r.placeBuildings('owner',{type,positions:[{x:4,z:15}],freeformPath:path,replaceFreeformIds:ids});assert.ok(result.success,result.error);for(const b of r.state.buildings)delete b.construction;}
for(const rails of [false,true])test(`${rails?'trains':'cars'} can turn onto a pinned branch after a trunk reshape`,()=>{
  const r=city(),type=rails?BT.RAIL_TRACK:BT.ROAD_STREET;
  draw(r,type,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r,type,[{x:17.5,z:5.5},{x:17.5,z:15.5}]);
  draw(r,type,[{x:4.5,z:16.5},{x:17.5,z:17.5},{x:30.5,z:16.5}],freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5},rails));
  if(rails){const n=new RailNetwork(r.state.buildings,40);assert.ok(n.findRoute(n.tileAt(4,16)!,[0,1,2,3],n.tileAt(17,5)!));}
  else{const n=new RoadNetwork(r.state.buildings,40);assert.ok(n.findRoute(n.tileAt(4,16)!,[0,1,2,3],{tile:n.tileAt(17,5)!,exitDir:-1}));assert.ok(n.tileAt(17,15)!.junction);}
});
test('crossing occupancy, deck and animated gates move together and discard the old crossing',()=>{
  const r=city();draw(r,BT.ROAD_STREET,[{x:4.5,z:15.5},{x:30.5,z:15.5}]);draw(r,BT.RAIL_TRACK,[{x:17.5,z:5.5},{x:17.5,z:26.5}]);
  const surface=new RailSurface();surface.rebuild(r.state.buildings,40,CITY_STYLES.classic);
  const frames=()=>{const out:any[]=[];surface.group.traverse(o=>{if(o.name==='freeform-level-crossing')out.push(o);});return out;};
  assert.equal(frames().length,1);assert.equal(frames()[0].position.z,15.5);
  draw(r,BT.ROAD_STREET,[{x:4.5,z:17.5},{x:30.5,z:17.5}],freeformRoadIdsAt(r.state.buildings,{x:4.5,z:15.5}));
  surface.rebuild(r.state.buildings,40,CITY_STYLES.classic);assert.equal(frames().length,1);assert.equal(frames()[0].position.z,17.5);
  const rail=new RailNetwork(r.state.buildings,40),road=new RoadNetwork(r.state.buildings,40);
  assert.equal(rail.tileAt(17,15)!.isCrossing,false);assert.equal(rail.tileAt(17,17)!.isCrossing,true);assert.equal(road.tileAt(17,17)!.railCrossing,true);
  const rig=(surface as any).crossings[0];assert.deepEqual(new Set(rig.keys),new Set(transportTopology(r.state.buildings).crossings[0].cells));
  surface.updateCrossings(new Set(rig.keys),1);assert.ok(rig.closedAmount>0);surface.clear();
});
test('parallel native road and rail in the same reservation never create crossing gates or stops',()=>{
  const r=city();draw(r,BT.ROAD_STREET,[{x:4.5,z:15.2},{x:30.5,z:15.2}]);draw(r,BT.RAIL_TRACK,[{x:4.5,z:15.8},{x:30.5,z:15.8}]);
  const rail=new RailNetwork(r.state.buildings,40),road=new RoadNetwork(r.state.buildings,40);assert.equal(rail.tileAt(17,15)!.isCrossing,false);assert.equal(road.tileAt(17,15)!.railCrossing,false);
  const surface=new RailSurface();surface.rebuild(r.state.buildings,40,CITY_STYLES.classic);assert.equal((surface as any).crossings.length,0);surface.clear();
});
