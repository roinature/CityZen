import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, type PlacedBuilding } from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });

const { createRoadSurface, indexRoads, ROAD_Y } = await import('../src/world/RoadSurface.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

const road = (x: number, z: number): PlacedBuilding => ({
  id: `road-${x}-${z}`, type: BuildingType.ROAD_STREET, position: { x, z }, placedBy: 'test', placedAt: 0,
});

/** Colour of the full road tile, ignoring markings and detail overlays. */
function carriageway(mesh: ReturnType<typeof createRoadSurface>, x: number, z: number): string {
  const position = mesh.geometry.getAttribute('position');
  const color = mesh.geometry.getAttribute('color');
  for (let i = 0; i < position.count; i += 3) {
    const xs = [0, 1, 2].map(j => position.getX(i + j));
    const zs = [0, 1, 2].map(j => position.getZ(i + j));
    if (Math.abs(Math.min(...xs) - x) > 1e-5 || Math.abs(Math.max(...xs) - x - 1) > 1e-5
      || Math.abs(Math.min(...zs) - z) > 1e-5 || Math.abs(Math.max(...zs) - z - 1) > 1e-5
      || ![0, 1, 2].every(j => Math.abs(position.getY(i + j) - ROAD_Y) < 1e-5)) continue;
    return [color.getX(i), color.getY(i), color.getZ(i)].map(n => n.toFixed(5)).join(',');
  }
  throw new Error(`No carriageway at ${x},${z}`);
}

test('connected streets keep a coherent surface and deterministic resurfaced stretches', () => {
  const buildings = [8, 14].flatMap(z => Array.from({ length: 24 }, (_, i) => road(i + 4, z)));
  const build = () => createRoadSurface(buildings, indexRoads(buildings), 40, { style: CITY_STYLES.classic, crossings: true });
  const first = build(), second = build();
  try {
    const colours = Array.from({ length: 20 }, (_, i) => carriageway(first, i + 6, 8));
    assert.ok(new Set(colours).size <= 4, 'the road changes in stretches, not in every tile');
    assert.ok(colours.some((c, i) => i > 0 && c === colours[i - 1]), 'neighbouring tiles share their treatment');
    assert.notEqual(carriageway(first, 10, 8), carriageway(first, 10, 14), 'parallel streets have distinct character');
    assert.equal(carriageway(first, 10, 8), carriageway(second, 10, 8), 'the treatment is stable across rebuilds');
  } finally {
    first.geometry.dispose(); second.geometry.dispose();
  }
});
