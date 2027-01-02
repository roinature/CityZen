import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';
import type { GroundTrack } from '../src/world/explore/GroundTrack.ts';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === './GroundTrack.js') return nextResolve('./GroundTrack.ts', context);
  return nextResolve(specifier, context);
} });
const { SurfacePilot } = await import('../src/world/explore/SurfacePilot.ts');
const { BICYCLE_TRACK, CAR_TRACK, MOTORCYCLE_TRACK } = await import('../src/world/explore/GroundTrack.ts');

function storage(): Storage {
  const entries = new Map<string, string>();
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: key => { entries.delete(key); },
    clear: () => entries.clear(),
    key: index => [...entries.keys()][index] ?? null,
    get length() { return entries.size; },
  };
}

test('mud contacts deform an open cell, avoid pavement, and survive a return visit', () => {
  const saved = storage();
  const surface = (x: number) => x < 1 ? 'road' as const : 'ground' as const;
  const make = () => new SurfacePilot(new THREE.Scene(), saved, 'test-world', surface, () => false, () => 0);
  const pilot = make();
  assert.equal(pilot.footstep('town', 0.9, 0.5, 0, 1), false);
  assert.equal(pilot.heightAt(0.9, 0.5, 0.01), 0.01);
  pilot.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 1);
  const wetGrip = pilot.gripAt(1.5, 0.5);
  pilot.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 0);
  assert.ok(pilot.gripAt(1.5, 0.5) > wetGrip);
  assert.equal(pilot.footstep('town', 1.5, 0.5, 0, 1), true);
  const contactX = 1.5 + 0.12 / 12;
  const deformed = pilot.heightAt(contactX, 0.5, 0.01);
  assert.ok(Math.abs(deformed - 0.01) > 1e-5, `expected changed footing, got ${deformed}`);
  pilot.dispose();

  const returned = make();
  returned.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 0);
  assert.ok(Math.abs(returned.heightAt(contactX, 0.5, 0.01) - deformed) < 1e-5);
  returned.dispose();
});

test('rolling wheels write tyre contacts only on open ground', () => {
  const saved = storage();
  const pilot = new SurfacePilot(new THREE.Scene(), saved, 'drive-world', x => x < 1 ? 'road' : 'ground', () => false, () => 0);
  pilot.update(1 / 60, 'town', { x: 0.5, z: 0.5, yaw: 0, kind: 'drive' }, 0.8);
  pilot.update(1 / 60, 'town', { x: 1.4, z: 0.5, yaw: 0, kind: 'drive' }, 0.8);
  pilot.update(1 / 60, 'town', { x: 1.45, z: 0.5, yaw: 0, kind: 'drive' }, 0.8);
  pilot.dispose();
  const marks = JSON.parse(saved.getItem('cityzen_surface_pilot_drive-world_town') ?? '{}') as Record<string, Array<{ kind: string }>>;
  assert.equal(marks['0,0'], undefined);
  assert.equal(marks['1,0']?.filter(mark => mark.kind === 'tyre').length, 4);
});

test('crossing a cell boundary keeps one continuous contact view without terrain tiles', () => {
  const scene = new THREE.Scene();
  const pilot = new SurfacePilot(scene, storage(), 'seam-world', () => 'ground', () => false, () => 0);
  pilot.update(1 / 60, 'town', { x: 1.98, z: 0.5, yaw: 0, kind: 'walk' }, 0.5);
  pilot.footstep('town', 1.98, 0.5, 0, 1);
  pilot.update(1 / 60, 'town', { x: 2.02, z: 0.5, yaw: 0, kind: 'walk' }, 0.5);
  pilot.footstep('town', 2.02, 0.5, 0, 1);
  pilot.update(1 / 60, 'town', { x: 2.02, z: 0.5, yaw: 0, kind: 'walk' }, 0.5);
  assert.equal(scene.getObjectByName('grounds-reactive'), undefined);
  assert.equal((scene.getObjectByName('grounds-foot-marks') as THREE.InstancedMesh).count, 2);
  pilot.dispose();
});

type Saved = Array<{ kind: string; print?: string; x: number; z: number }>;

/** Rolls a vehicle east over open ground at walking-pace frames and returns the marks it leaves. */
function drive(track: GroundTrack | null): Saved {
  const saved = storage();
  const pilot = new SurfacePilot(new THREE.Scene(), saved, 'w', () => 'ground', () => false, () => 0);
  for (let i = 0; i <= 60; i++) pilot.update(1 / 60, 'town', { x: 1 + i * 0.01, z: 0.5, yaw: 0, kind: 'drive', track }, 0);
  pilot.dispose();
  return Object.values(JSON.parse(saved.getItem('cityzen_surface_pilot_w_town') ?? '{}') as Record<string, Saved>).flat();
}
const lines = (marks: Saved) => new Set(marks.map(mark => (mark.z - 6).toFixed(2)));

test('a car leaves two tracks and a bike leaves one, even when slow', () => {
  assert.deepEqual([...lines(drive(CAR_TRACK))].sort(), ['-0.74', '0.74']);
  for (const track of [BICYCLE_TRACK, MOTORCYCLE_TRACK]) assert.deepEqual([...lines(drive(track))], ['0.00']);
  assert.equal(drive(null).length, 0, 'nothing while in the air');
});

test('a cart leaves its wheels\' tracks and the hoofprints of its team', () => {
  const marks = drive({ wheels: [{ ahead: -1, right: -0.6 }, { ahead: -1, right: 0.6 }], width: 0.1,
    team: { shape: 'hoof', size: 0.15, animals: [{ ahead: 1.5, right: 0 }] } });
  assert.deepEqual([...lines(marks.filter(mark => mark.kind === 'tyre'))].sort(), ['-0.60', '0.60']);
  const hooves = marks.filter(mark => mark.print === 'hoof');
  assert.ok(hooves.length >= 14 && hooves.length <= 17, `${hooves.length} hoofprints in 7.2 m`);
  assert.deepEqual([...lines(hooves)].sort(), ['-0.16', '0.16']);
});

test('hoofprints are drawn as hooves, not as feet or tyres', () => {
  const scene = new THREE.Scene();
  const pilot = new SurfacePilot(scene, storage(), 'w', () => 'ground', () => false, () => 0);
  pilot.hoofprint('town', 1.5, 0.5, 0, 'hoof', 0.15, 1);
  pilot.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'horse' }, 0);
  const count = (kind: string) => (scene.getObjectByName(`grounds-${kind}-marks`) as THREE.InstancedMesh).count;
  assert.deepEqual(['hoof', 'cloven', 'foot', 'tyre'].map(count), [1, 0, 0, 0]);
  pilot.dispose();
});

const TANK_TRACK: GroundTrack = { wheels: [], width: 0, treads: [-1, 1].map(side => ({ ahead: 0, right: side * 1.1, width: .55, pitch: .15 })) };
const savedMarks = (saved: Storage, world: string) => Object.values(JSON.parse(saved.getItem(`cityzen_surface_pilot_${world}_town`) ?? '{}') as Record<string, any[]>).flat();

test('tank belts leave two correctly spaced, wide rows of individual shoes even at slow speed and in reverse', () => {
  const saved = storage(), pilot = new SurfacePilot(new THREE.Scene(), saved, 'tank', () => 'ground', () => false, () => 0);
  const drive = (x: number) => pilot.update(1 / 60, 'town', { x, z: .5, yaw: 0, kind: 'drive', track: TANK_TRACK }, 0);
  for (let i = 0; i <= 60; i++) drive(1.5 + i * .005);
  pilot.save(); const forward = savedMarks(saved, 'tank');
  assert.ok(forward.length >= 46 && forward.length <= 48, `${forward.length} shoes over 3.6 metres`); assert.ok(forward.every(m => m.print === 'tread' && m.width === .55 && m.length < .15 && m.fromX === undefined));
  assert.deepEqual([...new Set(forward.map(m => (m.z - 6).toFixed(2)))].sort(), ['-1.10', '1.10']);
  for (const side of [-1, 1]) {
    const line = forward.filter(m => Math.sign(m.z - 6) === side);
    for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i].x - line[i - 1].x - .15) < 1e-6);
  }
  for (let i = 1; i <= 60; i++) drive(1.8 - i * .005);
  pilot.save(); const reversed = savedMarks(saved, 'tank'); assert.ok(reversed.length >= forward.length * 2 - 2);
  const count = reversed.length; for (let i = 0; i < 60; i++) drive(1.5); pilot.save(); assert.equal(savedMarks(saved, 'tank').length, count, 'standing still makes no marks'); pilot.dispose();
});

test('the outside belt lays more shoes through a corner; turning in place also leaves impressions', () => {
  const saved = storage(), pilot = new SurfacePilot(new THREE.Scene(), saved, 'corner', () => 'ground', () => false, () => 0);
  const radius = 3, cx = 18, cz = 15;
  for (let i = 0; i <= 90; i++) { const a = i * Math.PI / 180;
    pilot.update(1 / 60, 'town', { x: (cx + radius * Math.sin(a)) / 12, z: (cz + radius * Math.cos(a)) / 12, yaw: a, kind: 'drive', track: TANK_TRACK }, 0);
  }
  pilot.save(); const marks = savedMarks(saved, 'corner'); const outside = marks.filter(m => Math.hypot(m.x - cx, m.z - cz) > radius).length;
  assert.ok(outside > (marks.length - outside) * 1.8, `${outside} outer shoes, ${marks.length - outside} inner shoes`);
  const before = marks.length;
  for (let i = 1; i <= 45; i++) pilot.update(1 / 60, 'town', { x: (cx + radius) / 12, z: cz / 12, yaw: Math.PI / 2 + i * Math.PI / 180, kind: 'drive', track: TANK_TRACK }, 0);
  pilot.save(); assert.ok(savedMarks(saved, 'corner').length > before); pilot.dispose();
});

test('pavement gets scuffs above the road, soft ground gets impressions, and water/teleports/air leave no connecting trail', () => {
  const saved = storage(), scene = new THREE.Scene();
  const surface = (x: number) => x < .5 ? 'water' as const : x < 1 ? 'road' as const : 'ground' as const;
  const pilot = new SurfacePilot(scene, saved, 'surfaces', surface, () => false, () => 0, x => x < 1 ? .02 : .01);
  for (let i = 0; i <= 80; i++) pilot.update(1 / 60, 'town', { x: .6 + i * .01, z: .5, yaw: 0, kind: 'drive', track: TANK_TRACK }, 0);
  pilot.save(); const marks = savedMarks(saved, 'surfaces'); assert.ok(marks.some(m => m.surface === 'paved')); assert.ok(marks.some(m => !m.surface));
  assert.equal(pilot.heightAt(.8, .5, .02), .02, 'roads are never deformed');
  const mesh = scene.getObjectByName('grounds-tread-road-marks') as THREE.InstancedMesh, matrix = new THREE.Matrix4();
  assert.ok(mesh.count > 0); mesh.getMatrixAt(0, matrix); assert.ok(Math.abs(new THREE.Vector3().setFromMatrixPosition(matrix).y - .023) < 1e-6);
  const before = marks.length;
  pilot.update(1 / 60, 'town', { x: 5, z: .5, yaw: 0, kind: 'drive', track: TANK_TRACK }, 0);
  pilot.update(1 / 60, 'town', { x: 5.1, z: .5, yaw: 0, kind: 'drive', track: null }, 0);
  pilot.update(1 / 60, 'town', { x: 5.2, z: .5, yaw: 0, kind: 'drive', track: TANK_TRACK }, 0);
  pilot.save(); assert.equal(savedMarks(saved, 'surfaces').length, before);
  for (let i = 0; i <= 20; i++) pilot.update(1 / 60, 'town', { x: .1 + i * .01, z: .5, yaw: 0, kind: 'drive', track: TANK_TRACK }, 0);
  pilot.save(); assert.ok(savedMarks(saved, 'surfaces').every(m => m.x / 12 >= .5)); pilot.dispose();
});
