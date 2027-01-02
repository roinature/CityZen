import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { FestivalArenas, MAX_SPECTATORS, festivalArenaParts, festivalArenaSeats, festivalGround } = await import('../src/world/FestivalArena.ts');
const { modelObstacles } = await import('../src/world/ServiceModels.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const ROOT = new URL('../../', import.meta.url);

/** An arena as the game places one, without its meshes: 12 × 10 cells from (4, 4), turned by `yaw`. */
function placed(yaw = 0): THREE.Group {
  const model = new THREE.Group(), wrapper = new THREE.Group(), ground = new THREE.Group();
  ground.userData.festivalGround = true;
  ground.scale.setScalar(12 * 0.92 / 67.2);
  ground.position.y = 0.03;
  wrapper.add(ground);
  model.add(wrapper);
  model.position.set(10, 0, 9);
  model.rotation.y = yaw;
  return model;
}

/** Walks from (x, z) as WalkTraveller does: up steps of 0.06 cells, stopped by anything taller. */
function walk(map: InstanceType<typeof ObstacleMap>, x: number, z: number, dx: number, dz: number, far: number): { went: number; y: number } {
  let y = 0.035, went = 0;
  for (; went < far; went += 0.01) {
    const nx = x + dx * went, nz = z + dz * went;
    if (map.hits(nx, nz, 0.037, y + 0.06, y + 0.156)) break;
    const top = map.walkableTopAt(nx, nz, y + 0.06);
    if (top > -Infinity) y = top;
  }
  return { went, y };
}

test('an explorer can walk in by the gate and the corners and climb the stands and the pavilion', () => {
  const map = new ObstacleMap(24, modelObstacles(placed()));
  const gate = walk(map, 10, 14.1, 0, -1, 8.8);
  assert.ok(gate.went >= 8.8 && gate.y > 0.2, `through the gate, over the ring and up the pavilion's steps (${JSON.stringify(gate)})`);
  assert.ok(walk(map, 15.95, 13.9, -0.7, -0.7, 1.5).went >= 1.5, 'a corner is open');
  for (const [x, z, dx, dz] of [[7, 10.5, 0, 1], [13, 7.5, 0, -1], [13, 9, 1, 0], [7, 9, -1, 0]]) {
    const stand = walk(map, x, z, dx, dz, 5);
    assert.ok(stand.y > 0.6 && stand.went < 5, `up the stand towards (${dx}, ${dz}) and stopped by its back wall`);
  }
});

test('the spectators sit on the stands, clear of the aisles and facing the ground', () => {
  const seats = festivalArenaSeats(), top = Math.max(...festivalArenaParts().filter(p => p.walkable).map(p => p.max[1]));
  assert.ok(seats.length > 700 && seats.length <= MAX_SPECTATORS, `${seats.length} spectators`);
  assert.deepEqual(seats, festivalArenaSeats(), 'the same people every time');
  for (const seat of seats) {
    assert.ok(Math.abs(seat.x) < 33.3 && Math.abs(seat.z) < 24.7 && seat.y >= 0.35 && seat.y <= top);
    assert.ok(Math.abs(seat.x) > 26 || Math.abs(seat.z) > 17.4, 'off the arena floor');
    assert.ok(Math.sin(seat.yaw) * seat.x + Math.cos(seat.yaw) * seat.z < 0, 'facing in');
  }
});

test('arenas of older packs, with painted people of their own, are left alone', () => {
  const old = new THREE.Group();
  old.add(new THREE.Group());
  assert.equal(festivalGround(old), undefined);
  assert.ok(festivalGround(placed()));
});

test('the built arena carries its mark, and its people and elephants are no longer part of it', async () => {
  const file = await readFile(new URL('dlc/ancient-india/models/festival-arena.glb', ROOT));
  const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  assert.ok(gltf.nodes.some((n: { extras?: { festivalGround?: boolean } }) => n.extras?.festivalGround));
  const size = new THREE.Box3();
  for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
    const { min, max } = gltf.accessors[p.attributes.POSITION];
    size.expandByPoint(new THREE.Vector3(...min)).expandByPoint(new THREE.Vector3(...max));
  }
  assert.ok(Math.abs(size.max.x - 33.6) < 0.01 && Math.abs(size.max.z - 28) < 0.01, 'nothing overhangs the lot, which would shrink the whole arena');
});

test('the festival clips and light figures fit the people they are for', async () => {
  const folder = new URL('client/public/models/people/', ROOT);
  const parts = new URL('dlc/ancient-india/parts/', ROOT);
  const [festival, people] = await Promise.all([new URL('festival.json', parts), new URL('people.json', folder)].map(async f => JSON.parse(await readFile(f, 'utf8'))));
  const bin = await readFile(new URL('festival.bin', parts));
  const last = festival.clips.at(-1);
  assert.equal(last.row + last.frames, festival.rows);
  assert.deepEqual(Object.keys(festival.bodies).sort(), Object.keys(people.bodies).sort());
  assert.equal(festival.low.length, people.figures.length);
  festival.low.forEach(({ index, indexCount }: { index: number; indexCount: number }, i: number) => {
    const indices = new Uint16Array(bin.buffer.slice(bin.byteOffset + index, bin.byteOffset + index + indexCount * 2));
    assert.ok(indexCount < people.figures[i].indexCount / 2 && Math.max(...indices) < people.figures[i].vertices);
  });
  for (const name of ['Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Dance_Loop', 'Idle_Loop', 'Walk_Loop', 'Crouch_Fwd_Loop', 'Push_Loop']) {
    assert.ok(festival.clips.some((c: { name: string }) => c.name === name), name);
  }
});

test('an arena with nobody in it yet pushes nobody, and can be cleared', () => {
  const arenas = new FestivalArenas();
  assert.deepEqual(arenas.separateFrom(10, 9, 0.04), { dx: 0, dz: 0 });
  arenas.update(1 / 60);
  arenas.clear();
  assert.equal(arenas.group.children.length, 0);
});
