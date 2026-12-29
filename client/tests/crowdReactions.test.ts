import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
(globalThis as { self?: unknown }).self ??= globalThis;

const { SidewalkGraph } = await import('../src/world/people/SidewalkGraph.ts');
const { Crowd, makeRandom, WALK_SPEED } = await import('../src/world/people/Crowd.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
type Walker = import('../src/world/people/Crowd.ts').Walker;

const MODELS = path.resolve(import.meta.dirname, '../public/models');
const DT = 1 / 30;

/** A street of homes and shops, with people part-way through their walks. */
function town(seed = 5) {
  const lot = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}) =>
    ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'test', placedAt: 0, ...extra }) as PlacedBuilding;
  const b: PlacedBuilding[] = [];
  for (let x = 2; x <= 26; x++) {
    b.push(lot(BuildingType.ROAD_STREET, x, 10));
    const zone = { developmentLevel: 1, density: ZoneDensity.LOW };
    b.push(lot(x % 3 ? BuildingType.ZONE_RESIDENTIAL : BuildingType.ZONE_COMMERCIAL, x, 9, zone));
    b.push(lot(x % 2 ? BuildingType.ZONE_RESIDENTIAL : BuildingType.ZONE_COMMERCIAL, x, 11, zone));
  }
  const crowd = new Crowd(makeRandom(seed));
  crowd.setGraph(SidewalkGraph.build(b, indexRoads(b), 30));
  crowd.setDemand({ population: 600, homes: new Map() });
  for (let i = 0; i < 60; i++) crowd.update(DT);
  return crowd;
}

const strolling = (w: Walker) => w.presence >= 1 && !w.idle && !w.onRoad;
/** A spot just ahead of someone, looking back at them. */
function before(w: Walker, off = 0.12) {
  return [w.x + w.fx * off, w.z + w.fz * off, -w.fx, -w.fz] as const;
}
/** Someone out walking whom a player in front of them would pick out. */
function subject(crowd: InstanceType<typeof Crowd>, fits: (w: Walker) => boolean) {
  const w = crowd.walkers.find(w => strolling(w) && fits(w)
    && !crowd.walkers.some(o => o !== w && o.presence > 0 && Math.hypot(o.x - w.x, o.z - w.z) < 0.5));
  assert.ok(w, 'someone suitable is out');
  return w;
}

test('someone waved at stops, turns to the player, waves back and walks on', () => {
  for (const child of [false, true]) {
    const crowd = town(child ? 8 : 5);
    const w = subject(crowd, w => !!w.child === child);
    const spot = before(w);
    // Seen from the side, so that they have to turn.
    const [x, z] = [w.x - w.fz * 0.1, w.z + w.fx * 0.1];
    assert.equal(crowd.greet(x, z, w.fz, -w.fx), w);
    assert.ok(spot);
    const at = { x: w.x, z: w.z };
    for (let i = 0; i < 45; i++) crowd.update(DT);
    assert.equal(w.act?.kind, 'greet');
    assert.ok(w.idle && w.act.age > 0);
    assert.ok(Math.hypot(w.x - at.x, w.z - at.z) < 0.05, 'they stay put');
    const d = Math.hypot(x - w.x, z - w.z);
    assert.ok(((x - w.x) * w.fx + (z - w.z) * w.fz) / d > 0.95, 'they face the player');
    for (let i = 0; i < 120; i++) crowd.update(DT);
    assert.equal(w.act, undefined);
    assert.ok(Math.hypot(w.x - at.x, w.z - at.z) > 0.05, 'they walk on');
  }
});

test('nobody behind the player or far away answers a wave', () => {
  const crowd = town();
  const w = subject(crowd, () => true);
  assert.notEqual(crowd.greet(w.x - w.fx * 0.1, w.z - w.fz * 0.1, -w.fx, -w.fz), w);
  assert.equal(crowd.greet(-50, -50, 1, 0), null);
});

test('someone threatened answers back at most once, then runs away and gets away', () => {
  let bold = 0, ran = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const crowd = town(seed);
    const w = subject(crowd, w => !w.child);
    let spot = before(w);
    assert.equal(crowd.threaten(...spot), w);
    if (w.act?.kind === 'angry') {
      bold++;
      for (let i = 0; i < 30; i++) crowd.update(DT);
      spot = before(w);
      assert.equal(crowd.threaten(...spot), w);
    }
    assert.equal(w.act?.kind, 'flee');
    ran++;
    const from = Math.hypot(w.x - spot[0], w.z - spot[1]), stride = w.stride;
    for (let i = 0; i < 60 && crowd.walkers.includes(w); i++) crowd.update(DT);
    if (!crowd.walkers.includes(w) || w.idle || w.presence < 1) continue; // Indoors, or held at a kerb.
    assert.ok(Math.hypot(w.x - spot[0], w.z - spot[1]) > from, 'they get further away');
    assert.ok(w.stride - stride > WALK_SPEED * 2 * 1.8, 'they run');
  }
  assert.ok(bold > 0 && bold < ran, `${bold} of ${ran} stood up to it`);
});

test('children are never threatened, but run from a shot like everyone near it', () => {
  const crowd = town(8);
  const child = subject(crowd, w => !!w.child);
  assert.notEqual(crowd.threaten(...before(child)), child);
  assert.equal(child.act, undefined);
  assert.ok(crowd.startle(child.x, child.z, 0.4) >= 1);
  assert.equal(child.act?.kind, 'flee');
  for (const w of crowd.walkers) if (Math.hypot(w.x - child.x, w.z - child.z) > 0.4) assert.equal(w.act, undefined);
});

test('running people keep finite places and never outstay the panic', () => {
  const crowd = town(3);
  for (let k = 0; k < 6; k++) {
    crowd.startle(14, 10, 20);
    for (let i = 0; i < 90; i++) crowd.update(DT);
    for (const w of crowd.walkers) assert.ok([w.x, w.z, w.fx, w.fz, w.stride].every(Number.isFinite) && w.presence >= 0 && w.presence <= 1);
  }
  for (let i = 0; i < 240; i++) crowd.update(DT);
  assert.ok(crowd.walkers.every(w => !w.act));
});

test('both packs carry the reactions, inside their bone tables', () => {
  for (const pack of ['people', 'rocketbox-crowd']) {
    const data = JSON.parse(fs.readFileSync(`${MODELS}/${pack}/people.json`, 'utf8'));
    for (const [name, body] of Object.entries<any>(data.bodies)) {
      const clips = body.clips ?? data.clips;
      const child = name === 'girl' || name === 'boy';
      for (const act of child ? ['greet', 'flee'] : ['greet', 'angry', 'flee']) {
        const clip = clips.find((c: any) => c.act === act);
        assert.ok(clip, `${pack}/${name} can ${act}`);
        assert.ok(clip.row + clip.frames <= body.rows);
        if (act === 'flee') assert.ok(clip.walk && clip.stride > 1);
        else assert.ok(clip.oneShot && clip.duration < 4.6);
      }
    }
  }
});

test('gestures.glb turns only the upper body, so the legs keep walking', async () => {
  const file = fs.readFileSync(`${MODELS}/explorer/gestures.glb`);
  assert.ok(file.length < 200 * 1024, `${file.length} bytes`);
  const { animations } = await new Promise<{ animations: THREE.AnimationClip[] }>((resolve, reject) =>
    new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '', resolve as never, reject));
  assert.deepEqual(animations.map(a => a.name).sort(), ['threaten', 'wave']);
  for (const clip of animations) {
    assert.ok(clip.tracks.some(t => t.name === 'Bip01_R_UpperArm.quaternion'));
    for (const t of clip.tracks) {
      assert.match(t.name, /^Bip01_.*\.quaternion$/);
      assert.doesNotMatch(t.name, /Pelvis|Thigh|Calf|Foot|Toe|Spine\./);
      assert.ok(t.values.every(Number.isFinite));
    }
  }
});
