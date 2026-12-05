import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, ROUNDABOUT_TYPES, CELL_SIZE, getEffectiveSize, getRoundaboutGeometry, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { BuildingFactory } = await import('../src/world/BuildingFactory.ts');
const { RoadNetwork } = await import('../src/world/traffic/RoadNetwork.ts');
const { indexRoads, createRoadSurface } = await import('../src/world/RoadSurface.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const building = (id: string, type: BT, x: number, z: number): PlacedBuilding => ({ id, type, position: { x, z }, placedBy: 'p', placedAt: 0 });

for (const type of ROUNDABOUT_TYPES) {
  test(`${type} preview, road index, surface, and vehicle paths share the selected footprint`, () => {
    const { w, d } = getEffectiveSize(type);
    const geometry = getRoundaboutGeometry(type);
    const factory = new BuildingFactory();
    const model = factory.createGalleryModel(type, CITY_STYLES.classic);
    const bounds = new THREE.Box3().setFromObject(model);
    assert.ok(Math.abs(bounds.max.x - bounds.min.x - w * CELL_SIZE) < 0.001);
    const preview = factory.createPreview(type, true, CITY_STYLES.classic);
    const previewBounds = new THREE.Box3().setFromObject(preview);
    assert.ok(Math.abs(previewBounds.max.x - previewBounds.min.x - w * CELL_SIZE) < 0.001);
    const roundabout = building('ra', type, 10, 10);
    const roads = indexRoads([roundabout]);
    assert.equal(roads.size, w * d);
    const surface = createRoadSurface([roundabout], roads, 40, { style: CITY_STYLES.classic, crossings: true });
    const buffer = surface.geometry;
    assert.ok(buffer.getAttribute('position').count > 100);
    assert.ok(Array.from(buffer.getAttribute('position').array).every(Number.isFinite));

    // Straight and turning trips through each approach axis must stay outside the island.
    const mid = Math.floor(w / 2);
    const approaches: PlacedBuilding[] = [];
    for (let i = 1; i <= 3; i++) {
      approaches.push(building(`w${i}`, BT.ROAD_STREET, 10 - i, 10 + mid));
      approaches.push(building(`e${i}`, BT.ROAD_STREET, 10 + w - 1 + i, 10 + mid));
      approaches.push(building(`n${i}`, BT.ROAD_STREET, 10 + mid, 10 - i));
      approaches.push(building(`s${i}`, BT.ROAD_STREET, 10 + mid, 10 + w - 1 + i));
    }
    const net = new RoadNetwork([roundabout, ...approaches], 40);
    const ra = net.roundabouts.get('ra')!;
    assert.equal(ra.radius, geometry.laneRadius);
    assert.equal(net.tileAt(10 + mid, 10 + mid)!.links, 0, 'island has no traffic links');
    for (const [sx, sz, heading, gx, gz, exit] of [
      [7, 10 + mid, 0, 12 + w, 10 + mid, 0],
      [10 + mid, 7, 1, 10 + mid, 12 + w, 1],
      [7, 10 + mid, 0, 10 + mid, 7, 3],
    ]) {
      const steps = net.findRoute(net.tileAt(sx, sz)!, [heading], { tile: net.tileAt(gx, gz)!, exitDir: exit });
      assert.ok(steps, 'roundabout connects the approaches');
      const path = net.buildPath({ steps, exitDir: exit }, 0);
      assert.equal(path.events.filter(e => e.kind === 'roundabout').length, 1);
      let circulatingPoints = 0;
      for (let i = 0; i < path.xs.length; i++) {
        const radius = Math.hypot(path.xs[i] - ra.cx, path.zs[i] - ra.cz);
        assert.ok(radius > geometry.islandRadius, `vehicle cuts through island: ${radius}`);
        if (Math.abs(radius - ra.radius) < 0.001) circulatingPoints++;
      }
      assert.ok(circulatingPoints >= 4);
    }
    buffer.dispose();
  });
}
