import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
  type Footprint,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { gradeCityTerrain } = await import('../src/world/terrainGrading.ts');
const { analyzeRoadElevation, isDeckGround, raiseBridgeDecks } = await import('../src/world/bridgeDeck.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { kerbsideGroundAt, withGround } = await import('../src/world/ground.ts');

const N = 64;
const ROAD_Z = 30;

function makeField(fn: (cx: number, cz: number) => number): HeightField {
  const corners = N + 1;
  const cornerY = new Float32Array(corners * corners);
  let min = Infinity;
  let max = -Infinity;
  for (let cz = 0; cz <= N; cz++) {
    for (let cx = 0; cx <= N; cx++) {
      const y = fn(cx, cz);
      cornerY[cz * corners + cx] = y;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  const corner = (x: number, z: number) => cornerY[z * corners + x];
  const heightAt = (x: number, z: number) => {
    const cx = Math.max(0, Math.min(N, x));
    const cz = Math.max(0, Math.min(N, z));
    const x0 = Math.min(N - 1, Math.floor(cx));
    const z0 = Math.min(N - 1, Math.floor(cz));
    const fx = cx - x0;
    const fz = cz - z0;
    const nw = corner(x0, z0);
    const ne = corner(x0 + 1, z0);
    const sw = corner(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = corner(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  };
  const footprintRange = ({ x, z, w, d }: Footprint) => {
    let fMin = Infinity;
    let fMax = -Infinity;
    for (let cz = Math.floor(z); cz <= Math.ceil(z + d); cz++) {
      for (let cx = Math.floor(x); cx <= Math.ceil(x + w); cx++) {
        const y = corner(Math.max(0, Math.min(N, cx)), Math.max(0, Math.min(N, cz)));
        fMin = Math.min(fMin, y);
        fMax = Math.max(fMax, y);
      }
    }
    return { min: fMin, max: fMax };
  };
  return { scale: 0.1, cornerY, range: { min, max }, heightAt, footprintRange, padY: fp => footprintRange(fp).max };
}

/**
 * High hill with a ridge (tunnel) on the west, a downhill slope that drops into a
 * valley the road crosses on a viaduct, and lower ground to the east.
 */
function hillTunnelDownhillViaduct(): HeightField {
  return makeField(cx => {
    if (cx <= 12) return 2.2;
    if (cx <= 18) return 2.2 + 1.0 * Math.sin(((cx - 12) / 6) * Math.PI);
    if (cx <= 22) return 2.2 - (cx - 18) * 0.1;
    if (cx <= 32) return 1.8 - (cx - 22) * 0.12 - 0.9 * Math.sin(((cx - 22) / 10) * Math.PI);
    return 0.6;
  });
}

/** A plain steep hillside road with no viaduct or tunnel: graded terrain only. */
function steepHillside(): HeightField {
  return makeField(cx => (cx <= 18 ? 3.0 : cx >= 40 ? 0.58 : 3.0 - (cx - 18) * 0.11));
}

function road(x0: number, x1: number): PlacedBuilding[] {
  const buildings: PlacedBuilding[] = [];
  for (let x = x0; x < x1; x++) {
    buildings.push({ id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: ROAD_Z }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  return buildings;
}

function buildGround(base: HeightField, buildings: PlacedBuilding[]) {
  const isWater = () => false;
  const plan = analyzeRoadElevation(base, buildings, N, isWater);
  const graded = gradeCityTerrain(base, buildings, N, isWater, { preserveTerrain: plan.preserveTerrain })!;
  const deck = raiseBridgeDecks(graded, buildings, N, isWater)!;
  return { plan, graded, deck };
}

const EPS = 0.001;

test('downhill road from a hilltop tunnel over a viaduct has no stair-step jumps at tile seams', () => {
  const buildings = road(6, 44);
  const { plan, deck } = buildGround(hillTunnelDownhillViaduct(), buildings);
  assert.ok(plan.viaductCells.size > 5, 'scenario should include a downhill viaduct');
  assert.ok(isDeckGround(deck));

  for (let k = 7; k <= 43; k++) {
    for (const z of [ROAD_Z, ROAD_Z + 0.02, ROAD_Z + 0.25, ROAD_Z + 0.5, ROAD_Z + 0.75, ROAD_Z + 0.98, ROAD_Z + 1]) {
      const before = deck.heightAt(k - EPS, z);
      const after = deck.heightAt(k + EPS, z);
      assert.ok(
        Math.abs(after - before) < 0.005,
        `stair step at tile seam x=${k}, z=${z}: ${before.toFixed(4)} -> ${after.toFixed(4)}`,
      );
    }
  }

  let prev = deck.heightAt(7, ROAD_Z + 0.5);
  for (let x = 7 + 0.02; x <= 43; x += 0.02) {
    const y = deck.heightAt(x, ROAD_Z + 0.5);
    assert.ok(Math.abs(y - prev) < 0.01, `sudden change near x=${x.toFixed(2)}: ${prev.toFixed(4)} -> ${y.toFixed(4)}`);
    prev = y;
  }
});

test('downhill viaduct descends continuously without flat plateaus and sudden drops', () => {
  const buildings = road(6, 44);
  const { deck } = buildGround(hillTunnelDownhillViaduct(), buildings);
  assert.ok(isDeckGround(deck));
  const cells = [...Array(N).keys()].filter(x => deck.isViaductCell?.(x, ROAD_Z));
  const first = Math.min(...cells);
  const last = Math.max(...cells) + 1;
  const z = ROAD_Z + 0.5;
  const total = deck.heightAt(first, z) - deck.heightAt(last, z);
  assert.ok(total > 0.5, `viaduct should descend, drop=${total.toFixed(3)}`);

  const tiles = last - first;
  const average = total / tiles;
  for (let k = first; k < last; k++) {
    const drop = deck.heightAt(k + 0.02, z) - deck.heightAt(k + 0.98, z);
    assert.ok(drop > average * 0.5, `tile ${k} is a flat plateau on the downhill viaduct (drop ${drop.toFixed(4)}, average ${average.toFixed(4)})`);
    assert.ok(drop < average * 1.6, `tile ${k} drops too steeply (drop ${drop.toFixed(4)}, average ${average.toFixed(4)})`);
  }
  let prev = deck.heightAt(first, z);
  for (let x = first + 0.02; x <= last; x += 0.02) {
    const y = deck.heightAt(x, z);
    assert.ok(y <= prev + 1e-4, `viaduct rises going downhill at x=${x.toFixed(2)}`);
    prev = y;
  }
});

test('steep graded hillside road keeps a continuous grade with no per-tile steps', () => {
  const buildings = road(6, 52);
  const { plan, deck } = buildGround(steepHillside(), buildings);
  assert.equal(plan.viaductCells.size, 0);
  for (let k = 7; k <= 51; k++) {
    for (const z of [ROAD_Z + 0.1, ROAD_Z + 0.5, ROAD_Z + 0.9]) {
      const before = deck.heightAt(k - EPS, z);
      const after = deck.heightAt(k + EPS, z);
      assert.ok(Math.abs(after - before) < 0.005, `stair step on graded road at x=${k}, z=${z}`);
    }
  }
  const z = ROAD_Z + 0.5;
  const total = deck.heightAt(20, z) - deck.heightAt(38, z);
  assert.ok(total > 1, 'hillside road descends');
  const average = total / 18;
  for (let k = 20; k < 38; k++) {
    const drop = deck.heightAt(k + 0.02, z) - deck.heightAt(k + 0.98, z);
    assert.ok(drop > average * 0.4, `graded road tile ${k} is flat then steps (drop ${drop.toFixed(4)})`);
  }
});

test('viaduct deck slabs, girders and parapets follow the slope and meet at tile seams', () => {
  const buildings = road(6, 44);
  const { deck } = buildGround(hillTunnelDownhillViaduct(), buildings);
  assert.ok(isDeckGround(deck));
  withGround(deck, () => {
    const bridges = new BridgeStructures();
    bridges.rebuild(buildings, N, Object.values(CITY_STYLES)[0], () => false);
    const root = bridges.group;
    root.updateMatrixWorld(true);
    const verts: THREE.Vector3[] = [];
    root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) verts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
    });
    assert.ok(verts.length > 1000, 'viaduct structure should be built');

    const cells = [...Array(N).keys()].filter(x => deck.isViaductCell?.(x, ROAD_Z));
    const first = Math.min(...cells);
    const last = Math.max(...cells) + 1;

    const tops: number[] = [];
    for (let k = first + 1; k < last; k++) {
      const near = verts.filter(v => Math.abs(v.x - k) < 0.03 && v.z > ROAD_Z && v.z < ROAD_Z + 1);
      assert.ok(near.length > 0, `no structure vertices at seam x=${k}`);
      const top = Math.max(...near.map(v => v.y));
      tops.push(top);
      const expected = deck.heightAt(k, ROAD_Z + 0.5);
      assert.ok(
        top - expected > 0.1 && top - expected < 0.2,
        `parapet top at seam x=${k} is ${(top - expected).toFixed(3)} above the deck; it should ride ~0.15 above the sloped deck`,
      );
      const slab = near.filter(v => v.y < expected + 0.03 && v.y > expected - 0.2);
      assert.ok(slab.length > 0, `deck slab missing at seam x=${k}`);
    }
    for (let i = 1; i < tops.length; i++) {
      assert.ok(tops[i] < tops[i - 1] + 1e-3, `structure does not descend between seams ${i - 1} and ${i}`);
    }

    for (let c = first + 1; c < last - 1; c++) {
      const uphill = verts.filter(v => Math.abs(v.x - (c + 0.03)) < 0.025 && v.z > ROAD_Z && v.z < ROAD_Z + 1);
      const downhill = verts.filter(v => Math.abs(v.x - (c + 0.97)) < 0.025 && v.z > ROAD_Z && v.z < ROAD_Z + 1);
      if (!uphill.length || !downhill.length) continue;
      const topUp = Math.max(...uphill.map(v => v.y));
      const topDown = Math.max(...downhill.map(v => v.y));
      const deckDrop = deck.heightAt(c + 0.03, ROAD_Z + 0.5) - deck.heightAt(c + 0.97, ROAD_Z + 0.5);
      assert.ok(
        Math.abs((topUp - topDown) - deckDrop) < 0.01,
        `tile ${c} structure is not sloped with the deck: structure drop ${(topUp - topDown).toFixed(4)}, deck drop ${deckDrop.toFixed(4)}`,
      );
    }
  });
});

test('street lamps beside a raised viaduct stand on the deck, not on the valley floor', () => {
  const buildings = road(6, 44);
  const { deck } = buildGround(hillTunnelDownhillViaduct(), buildings);
  assert.ok(isDeckGround(deck));
  withGround(deck, () => {
    const cells = [...Array(N).keys()].filter(x => deck.isViaductCell?.(x, ROAD_Z));
    const mid = cells[Math.floor(cells.length / 2)];
    const lampZ = ROAD_Z - 0.05;
    const deckY = deck.heightAt(mid + 0.5, ROAD_Z + 0.5);
    assert.ok(deck.heightAt(mid + 0.5, lampZ) < deckY - 0.3, 'lamp spot beside the viaduct is over the valley');
    assert.ok(Math.abs(kerbsideGroundAt(mid + 0.5, lampZ) - deckY) < 0.05, 'lamp beside the viaduct should stand on the deck');
    assert.equal(kerbsideGroundAt(8.5, ROAD_Z - 0.05), deck.heightAt(8.5, ROAD_Z - 0.05));
  });
});
