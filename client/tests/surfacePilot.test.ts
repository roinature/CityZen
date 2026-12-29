import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SurfacePilot } from '../src/world/explore/SurfacePilot.ts';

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
  const sun = new THREE.Vector3(0, 1, 0);
  const pilot = make();
  assert.equal(pilot.footstep('town', 0.9, 0.5, 0, 1), false);
  assert.equal(pilot.heightAt(0.9, 0.5, 0.01), 0.01);
  pilot.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 1, sun);
  const wetGrip = pilot.gripAt(1.5, 0.5);
  pilot.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 0, sun);
  assert.ok(pilot.gripAt(1.5, 0.5) > wetGrip);
  assert.equal(pilot.footstep('town', 1.5, 0.5, 0, 1), true);
  const contactX = 1.5 + 0.12 / 12;
  const deformed = pilot.heightAt(contactX, 0.5, 0.01);
  assert.ok(Math.abs(deformed - 0.01) > 1e-5, `expected changed footing, got ${deformed}`);
  pilot.dispose();

  const returned = make();
  returned.update(1 / 60, 'town', { x: 1.5, z: 0.5, yaw: 0, kind: 'walk' }, 0, sun);
  assert.ok(Math.abs(returned.heightAt(contactX, 0.5, 0.01) - deformed) < 1e-5);
  returned.dispose();
});

test('rolling wheels write tyre contacts only on open ground', () => {
  const saved = storage();
  const pilot = new SurfacePilot(new THREE.Scene(), saved, 'drive-world', x => x < 1 ? 'road' : 'ground', () => false, () => 0);
  const sun = new THREE.Vector3(0, 1, 0);
  pilot.update(1 / 60, 'town', { x: 0.5, z: 0.5, yaw: 0, kind: 'drive' }, 0.8, sun);
  pilot.update(1 / 60, 'town', { x: 1.4, z: 0.5, yaw: 0, kind: 'drive' }, 0.8, sun);
  pilot.update(1 / 60, 'town', { x: 1.45, z: 0.5, yaw: 0, kind: 'drive' }, 0.8, sun);
  pilot.dispose();
  const marks = JSON.parse(saved.getItem('cityzen_surface_pilot_drive-world_town') ?? '{}') as Record<string, Array<{ kind: string }>>;
  assert.equal(marks['0,0'], undefined);
  assert.equal(marks['1,0']?.filter(mark => mark.kind === 'tyre').length, 4);
});
