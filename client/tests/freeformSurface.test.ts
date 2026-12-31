import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CELL_SIZE, getEffectiveSize, planFreeformTransport } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
}});
const { buildFreeformTransport, disposeFreeformTransport } = await import('../src/world/FreeformTransportSurface.ts');
const { RoadSurface, indexRoads } = await import('../src/world/RoadSurface.ts');
const { RailSurface } = await import('../src/world/RailSurface.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const path = [{ x: 4.3, z: 5.2 }, { x: 8.7, z: 9.4 }, { x: 14.2, z: 7.5 }];

test('continuous road and rail geometry stays inside reserved footprints and contains only finite vertices', () => {
  for (const type of [BuildingType.ROAD_STREET, BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY, BuildingType.RAIL_TRACK, BuildingType.RAIL_ELECTRIFIED]) {
    for (const [i, piece] of planFreeformTransport(path, type, 40).entries()) {
      const b = { id: String(i), type, position: piece.position, orientation: 'EW' as const, placedBy: '', placedAt: 0, freeformSegments: piece.segments };
      const group = buildFreeformTransport([b]);
      const { w, d } = getEffectiveSize(type, 'EW');
      group.traverse(child => {
        if (!('geometry' in child)) return;
        const attr = (child as any).geometry.attributes.position;
        assert.ok(attr.count > 0);
        for (let j = 0; j < attr.count; j++) {
          const x = attr.getX(j) / CELL_SIZE, z = attr.getZ(j) / CELL_SIZE;
          assert.ok(Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(attr.getY(j)));
          assert.ok(x >= b.position.x - 1e-5 && x <= b.position.x + w + 1e-5);
          assert.ok(z >= b.position.z - 1e-5 && z <= b.position.z + d + 1e-5);
        }
      });
      disposeFreeformTransport(group);
    }
  }
});

test('tile surface renderers leave freeform footprints to the continuous surface', () => {
  for (const type of [BuildingType.ROAD_STREET, BuildingType.RAIL_TRACK]) {
    const buildings = planFreeformTransport(path, type, 40).map((p, i) => ({ id: String(i), type, position: p.position,
      orientation: 'EW' as const, placedBy: '', placedAt: 0, freeformSegments: p.segments }));
    const roads = new RoadSurface();
    const mesh = roads.build(buildings, indexRoads(buildings), 40, { style: CITY_STYLES.classic, crossings: true });
    assert.equal(mesh.geometry.attributes.position.count, 0, 'no square roads or grid sidewalks under the ribbon');
    const rails = new RailSurface(); rails.rebuild(buildings, 40, CITY_STYLES.classic);
    let vertices = 0; rails.group.traverse(child => { if ('geometry' in child) vertices += (child as any).geometry.attributes.position.count; });
    assert.equal(vertices, 0, 'no square track geometry under the curved rails');
    roads.clear(); rails.clear(); mesh.geometry.dispose();
  }
});

test('freeform streets have raised vertical kerbs, a crown, and the shared weathered road material', () => {
  const type = BuildingType.ROAD_STREET;
  const buildings = planFreeformTransport([{ x: 4.5, z: 8.5 }, { x: 12.5, z: 8.5 }], type, 40)
    .map((p, i) => ({ id: String(i), type, position: p.position, orientation: 'EW' as const, placedBy: '', placedAt: 0, freeformSegments: p.segments }));
  const group = buildFreeformTransport(buildings);
  let vertical = 0, kerb = 0, crown = 0;
  group.traverse(child => {
    if (!('geometry' in child)) return;
    const mesh = child as any, p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
    assert.match(mesh.material.customProgramCacheKey(), /cityzen-road-pbr/);
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getY(i)) < .1) vertical++;
      if (p.getY(i) / CELL_SIZE > .034) kerb++;
      if (p.getY(i) / CELL_SIZE > .022 && p.getY(i) / CELL_SIZE < .024) crown++;
    }
  });
  assert.ok(vertical > 0 && kerb > 0 && crown > 0, 'solid road cross-section and kerb faces are present');
  disposeFreeformTransport(group);
});
