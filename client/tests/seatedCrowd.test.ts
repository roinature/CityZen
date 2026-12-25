import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { bakeSeatedCrowd } = await import('../src/world/people/SeatedCrowd.ts');

const pack = new URL('../public/models/rocketbox-crowd/', import.meta.url);
const data = JSON.parse(await readFile(new URL('people.json', pack), 'utf8'));
const file = await readFile(new URL('people.bin', pack));
const bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const people = { data, bin, textures: {}, bones: {}, scale: 1 } as never;

test('every Rocketbox body carries a seated driver and passenger frame', () => {
  for (const [name, body] of Object.entries<{ rows: number; seated?: Record<string, number> }>(data.bodies)) {
    assert.ok(body.seated, `${name} has seated frames`);
    for (const row of Object.values(body.seated!)) assert.ok(row >= 0 && row < body.rows, `${name} seated row in range`);
  }
});

test('the crowd sit in cars: hips at the seat, facing the nose, children smaller', () => {
  const crowd = bakeSeatedCrowd(people, .21);
  assert.equal(crowd.adults.length, 12);
  assert.equal(crowd.children.length, 4);
  const tops: Record<string, number[]> = { adult: [], child: [] };
  for (const [kind, list] of [['adult', crowd.adults], ['child', crowd.children]] as const) {
    for (const person of list) {
      for (const seat of ['driver', 'passenger'] as const) {
        const { geometry } = person[seat];
        const box = geometry.boundingBox!;
        assert.equal(geometry.getAttribute('crowdJoints'), undefined, 'baked geometry is static');
        tops[kind].push(box.max.y);
        assert.ok(box.max.y > .06 && box.max.y < .14, `${kind} ${seat} head top ${box.max.y.toFixed(3)} above the hips`);
        assert.ok(box.max.x > .06, `${kind} ${seat} knees reach toward the nose (${box.max.x.toFixed(3)})`);
        assert.ok(box.min.x > -.06, `${kind} ${seat} nothing behind the seat back (${box.min.x.toFixed(3)})`);
        assert.ok(box.min.y < -.01, `${kind} ${seat} legs down toward the floor (${box.min.y.toFixed(3)})`);
        assert.ok(Math.abs(box.max.z + box.min.z) < .03, `${kind} ${seat} centred on the seat`);
      }
    }
    // Driver's hands reach out for the wheel, above the knees; a passenger's rest in the lap.
    for (const person of list) {
      const ahead = (g: THREE.BufferGeometry) => {
        const p = g.getAttribute('position');
        let count = 0;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > .035 && p.getX(i) > .04) count++;
        return count;
      };
      const driver = ahead(person.driver.geometry), passenger = ahead(person.passenger.geometry);
      assert.ok(driver > passenger + 20, `driver's hands out ahead (${driver} vs ${passenger} vertices)`);
    }
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(mean(tops.child) < mean(tops.adult) * .9, 'children sit lower than adults');
});
