import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, BuildingType, collectStreets, S2C, type StreetNaming } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0,-3)+'.ts',context);
  return nextResolve(specifier,context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

test('authoritative P2P commands broadcast names and preserve them in save/backup snapshots', async () => {
  const room = new CityRoom('naming-host', 'Test', 'owner', 'Mayor');
  room.state.buildings = Array.from({length:5},(_,x)=>({id:`road-${x}`,type:BuildingType.ROAD_STREET,position:{x:x+2,z:4},placedBy:'owner',placedAt:0}));
  const street = collectStreets(room.state.buildings)[0];
  const naming: StreetNaming = {
    theme: 'heritage',
    seed: 12,
    names: Object.fromEntries(street.cells.map(key => [key, 'Lantern Street'])),
    custom: { roots: ['Sakura', 'Nihon'], xSuffixes: ['-dōri'], zSuffixes: ['-chō'], separator: '' },
  };
  const record = {version:2 as const,worldId:'names-world',clock:room.state.clock,population:[],cities:[{city:room.state,createdAt:1,savedAt:1}],savedAt:1};
  const events: Array<{event:string;data:any}> = [];
  let saved: any;
  const sink={onCityEvent:(_id:string,event:string,data:unknown)=>events.push({event,data}),onOwnedSummariesChanged(){},onRemoteMigration(){},persist:async(value:unknown)=>{saved=structuredClone(value);}};
  const host = new LocalCityHost('names-world','owner',record,sink);
  try {
    assert.ok(host.handleCommand(room.id,'streetNames',{naming},'owner','local').success);
    assert.ok(events.some(e=>e.event===S2C.CITY_STATE && e.data.city.streetNaming.names[street.cells[0]]==='Lantern Street'));
    await host.flushSave();
    assert.equal(saved.cities[0].city.streetNaming.names[street.cells[0]],'Lantern Street');
    const restored = new LocalCityHost('names-world','owner',JSON.parse(JSON.stringify(saved)),sink);
    try { assert.deepEqual(restored.toOwnedWorldRecord().cities[0].city.streetNaming,naming); } finally { restored.stop(); }
  } finally { host.stop(); }
});
