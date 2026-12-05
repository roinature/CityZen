import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');

function junctionFixture() {
 const state=new CityRoom('test','test','qa','QA').state;state.grid=createEmptyGrid();state.buildings=[];
 for(let x=4;x<=24;x++)state.buildings.push({id:`h${x}`,type:BT.ROAD_STREET,position:{x,z:10},placedBy:'qa',placedAt:0});
 for(let z=11;z<=25;z++)state.buildings.push({id:`v${z}`,type:BT.ROAD_STREET,position:{x:14,z},placedBy:'qa',placedAt:0});
 const manager=new CarManager(new THREE.Scene()),m=manager as any;m.createAmbientMesh=()=>{const mesh=new THREE.Group();mesh.scale.setScalar(.65);return mesh;};for(const model of ['pickup','cheetah','mini','civic','fiesta','kansai'])m[`${model}Status`]='failed';manager.setMaxCars(0);manager.update(1/60,state);
 function car(x:number,z:number,dir:number,gx:number,gz:number) {
  let c;
  for(let attempt=0;attempt<100&&!c;attempt++)c=m.spawnCar(m.network);
  assert.ok(c);
  const trip=m.planTrip(m.network,m.network.tileAt(x,z),[dir],m.network.tileAt(gx,gz));assert.ok(trip);
  m.setPath(c,trip.path,trip.steps.map(s=>s.tile),trip.steps.map(s=>s.dir));
  const e=c.path.events[0];assert.ok(e);c.s=e.sEntry-.25-.03;m.place(c);m.cars.push(c);return c;
 }
 return {m,manager,state,car};
}

function obstacle(f: ReturnType<typeof junctionFixture>, template: any, x: number, z: number) {
 const car = { ...template, id: 1000, mesh: new THREE.Group(), x, z, v: 0, path: { ...template.path, events: [] }, ev: 0, permitted: false };
 f.m.cars.push(car);f.m.buildHash();return car;
}

test('a blocked exit does not hold priority over a ready crossing movement', () => {
 const f=junctionFixture();
 const blocked=f.car(10,10,0,20,10),ready=f.car(14,15,3,8,10);
 obstacle(f,blocked,15.3,10.75);
 assert.equal(f.m.exitClear(blocked,blocked.path.events[0]),false);
 assert.equal(f.m.exitClear(ready,ready.path.events[0]),true);
 f.m.time=1;f.m.frame=1;f.m.control(blocked);
 f.m.time=2;f.m.control(ready);
 assert.equal(blocked.permitted,false);
 assert.equal(ready.permitted,true,'clear movement must proceed while the other exit is blocked');
});

test('a waiting car loses priority when its exit fills, regardless of processing order', () => {
 const f=junctionFixture();
 const blocked=f.car(10,10,0,20,10),ready=f.car(14,15,3,8,10);
 const e=blocked.path.events[0],j=e.junction;
 f.m.time=1;f.m.frame=1;
 j.waiting.set(blocked,f.m.movementFor(blocked,e));
 obstacle(f,blocked,15.3,10.75);
 f.m.time=2;f.m.frame=2;f.m.control(ready);
 assert.equal(ready.permitted,true);
});

test('ready conflicting arrivals still give way in arrival order', () => {
 const f=junctionFixture();
 const first=f.car(10,10,0,20,10),second=f.car(14,15,3,8,10);
 f.m.buildHash();f.m.time=1;f.m.frame=1;f.m.control(first);
 f.m.time=2;f.m.control(second);
 assert.equal(first.permitted,true);
 assert.equal(second.permitted,false,'an occupied crossing must remain protected');
});

test('cars farther from the give-way line do not reserve priority yet', () => {
 const f=junctionFixture();
 const far=f.car(10,10,0,20,10),ready=f.car(14,15,3,8,10);
 far.s-=1.5;f.m.place(far);f.m.buildHash();
 f.m.time=1;f.m.frame=1;f.m.control(far);
 f.m.time=2;f.m.control(ready);
 assert.equal(ready.permitted,true);
 assert.equal(far.path.events[0].junction.waiting.has(far),false);
});

test('a signal queue cannot reserve the junction from behind its leader', () => {
 const f=junctionFixture();const car=f.car(10,10,0,20,10);
 const e=car.path.events[0];e.junction.control='signal';e.junction.phase=0;
 car.s=e.sEntry-.25-.4;f.m.place(car);car.leaderGap=.12;
 f.m.control(car);
 assert.equal(car.permitted,false);
 assert.equal(e.junction.occupants.length,0);
});

test('a blocked reservation outside the junction is released on the next frame', () => {
 const f=junctionFixture();const car=f.car(10,10,0,20,10);
 const e=car.path.events[0];car.s=e.sEntry-.25-.4;f.m.place(car);
 f.m.grant(car,e);
 const leader=obstacle(f,car,car.x+.62,car.z);
 leader.s=car.s+.62;leader.seg=0;leader.routeInvalid=true;
 f.m.adjustCarCount=()=>{};
 f.manager.update(1/60,f.state);
 assert.equal(car.permitted,false);
 assert.ok(!e.junction.occupants.some((o:any)=>o.car===car));
});

test('entry clearance includes the following distance, even at the stop line', () => {
 const f=junctionFixture();const car=f.car(10,10,0,20,10);
 const e=car.path.events[0];e.junction.control='signal';e.junction.phase=0;
 car.leaderGap=.13; // Only .01 cells of usable space, short of the .03 to entry.
 f.m.control(car);
 assert.equal(car.permitted,false);
});

test('cars already inside keep priority even when their exit becomes blocked', () => {
 const f=junctionFixture();const car=f.car(10,10,0,20,10);
 const e=car.path.events[0];car.s=e.sEntry;f.m.place(car);f.m.grant(car,e);
 const leader=obstacle(f,car,15.3,10.75);leader.routeInvalid=true;
 f.m.adjustCarCount=()=>{};
 f.manager.update(1/60,f.state);
 assert.equal(car.permitted,true);
 assert.ok(e.junction.occupants.some((o:any)=>o.car===car));
});
