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
