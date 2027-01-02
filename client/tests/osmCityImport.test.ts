import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS, ZoneDensity, collectStreets, sculptSideCount, streetNamesAt } from '@cityzen/shared';
import {
  IDEAL_IMPORT_SPAN_METRES,
  MAPZEN_ELEVATION_CREDIT,
  MAX_IMPORT_SPAN_METRES,
  MIN_IMPORT_SPAN_METRES,
  OSM_ATTRIBUTION_CREDIT,
  computeDominantBearingDeg,
  convertOsmToCityState,
  isAxisAlignedPolyline,
  pickOsmStreetName,
  simplifyPolyline,
  measureBounds,
  squareBoundsAroundCenter,
  validateImportBounds,
  type OverpassResponse,
} from '../src/realmap/osmToCity.ts';
import { buildOverpassQuery, fetchOverpassArea } from '../src/realmap/osmOverpass.ts';
import { decodeTerrariumMetres, latLonToTileFrac } from '../src/realmap/osmElevation.ts';
import { resolveImportBounds } from '../src/realmap/realCityImport.ts';

// A ~768 m x 768 m bounding box centered on Dizengoff / Rothschild in central Tel Aviv
const TEL_AVIV_BOUNDS = squareBoundsAroundCenter(
  { west: 34.770, south: 32.068, east: 34.782, north: 32.078 },
  IDEAL_IMPORT_SPAN_METRES,
);

function buildFixture(): OverpassResponse {
  const { west, south, east, north } = TEL_AVIV_BOUNDS;
  const lat = (t: number) => south + (north - south) * t;
  const lon = (t: number) => west + (east - west) * t;

  return {
    elements: [
      // Road 1: horizontal avenue across the middle (t_lat = 0.5)
      { type: 'node', id: 1, lat: lat(0.5), lon: lon(0.1) },
      { type: 'node', id: 2, lat: lat(0.5), lon: lon(0.9) },
      { type: 'way', id: 100, nodes: [1, 2], tags: { highway: 'primary', name: 'Rothschild Blvd' } },

      // Road 2: vertical street crossing the road (t_lon = 0.5)
      { type: 'node', id: 3, lat: lat(0.15), lon: lon(0.5) },
      { type: 'node', id: 4, lat: lat(0.85), lon: lon(0.5) },
      { type: 'way', id: 101, nodes: [3, 4], tags: { highway: 'residential' } },

      // Rail line crossing Road 1 at t_lon = 0.3
      { type: 'node', id: 5, lat: lat(0.2), lon: lon(0.3) },
      { type: 'node', id: 6, lat: lat(0.8), lon: lon(0.3) },
      { type: 'way', id: 102, nodes: [5, 6], tags: { railway: 'light_rail', electrified: 'contact_line' } },

      // Water pond polygon in bottom-right corner
      { type: 'node', id: 10, lat: lat(0.12), lon: lon(0.72) },
      { type: 'node', id: 11, lat: lat(0.12), lon: lon(0.88) },
      { type: 'node', id: 12, lat: lat(0.28), lon: lon(0.88) },
      { type: 'node', id: 13, lat: lat(0.28), lon: lon(0.72) },
      { type: 'way', id: 200, nodes: [10, 11, 12, 13, 10], tags: { natural: 'water' } },

      // Park polygon in top-left corner
      { type: 'node', id: 20, lat: lat(0.72), lon: lon(0.10) },
      { type: 'node', id: 21, lat: lat(0.72), lon: lon(0.24) },
      { type: 'node', id: 22, lat: lat(0.86), lon: lon(0.24) },
      { type: 'node', id: 23, lat: lat(0.86), lon: lon(0.10) },
      { type: 'way', id: 300, nodes: [20, 21, 22, 23, 20], tags: { leisure: 'park', name: 'Meir Garden' } },

      // High-rise residential apartment building
      { type: 'node', id: 30, lat: lat(0.58), lon: lon(0.58) },
      { type: 'node', id: 31, lat: lat(0.58), lon: lon(0.66) },
      { type: 'node', id: 32, lat: lat(0.66), lon: lon(0.66) },
      { type: 'node', id: 33, lat: lat(0.66), lon: lon(0.58) },
      { type: 'way', id: 400, nodes: [30, 31, 32, 33, 30], tags: { building: 'apartments', 'building:levels': '8' } },

      // Commercial retail building
      { type: 'node', id: 40, lat: lat(0.32), lon: lon(0.12) },
      { type: 'node', id: 41, lat: lat(0.32), lon: lon(0.22) },
      { type: 'node', id: 42, lat: lat(0.42), lon: lon(0.22) },
      { type: 'node', id: 43, lat: lat(0.42), lon: lon(0.12) },
      { type: 'way', id: 401, nodes: [40, 41, 42, 43, 40], tags: { building: 'retail', 'building:levels': '3' } },

      // Industrial warehouse
      { type: 'node', id: 50, lat: lat(0.14), lon: lon(0.12) },
      { type: 'node', id: 51, lat: lat(0.14), lon: lon(0.22) },
      { type: 'node', id: 52, lat: lat(0.24), lon: lon(0.22) },
      { type: 'node', id: 53, lat: lat(0.24), lon: lon(0.12) },
      { type: 'way', id: 402, nodes: [50, 51, 52, 53, 50], tags: { building: 'warehouse' } },

      // Civic POI node: school
      { type: 'node', id: 60, lat: lat(0.75), lon: lon(0.75), tags: { amenity: 'school', name: 'Central School' } },
    ],
  };
}

describe('bounds validation & size limits', () => {
  it('accepts a ~768 m town-scale square', () => {
    const res = validateImportBounds(TEL_AVIV_BOUNDS);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.ok(Math.abs(res.metrics.widthMetres - IDEAL_IMPORT_SPAN_METRES) < 5);
      assert.ok(Math.abs(res.metrics.heightMetres - IDEAL_IMPORT_SPAN_METRES) < 5);
    }
  });

  it('rejects an area larger than MAX_IMPORT_SPAN_METRES with a clear error', () => {
    const huge = squareBoundsAroundCenter(TEL_AVIV_BOUNDS, MAX_IMPORT_SPAN_METRES + 800);
    const res = validateImportBounds(huge);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, 'AREA_TOO_LARGE');
      assert.match(res.message, /too large/i);
    }
  });

  it('rejects an area smaller than MIN_IMPORT_SPAN_METRES', () => {
    const tiny = squareBoundsAroundCenter(TEL_AVIV_BOUNDS, MIN_IMPORT_SPAN_METRES - 50);
    const res = validateImportBounds(tiny);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, 'AREA_TOO_SMALL');
      assert.match(res.message, /too small/i);
    }
  });

  it('resolveImportBounds crops a rectangular valid viewport to a centered square', () => {
    const rect = {
      west: TEL_AVIV_BOUNDS.west - 0.002,
      east: TEL_AVIV_BOUNDS.east + 0.002,
      south: TEL_AVIV_BOUNDS.south,
      north: TEL_AVIV_BOUNDS.north,
    };
    const resolved = resolveImportBounds(rect);
    const m = measureBounds(resolved);
    assert.ok(Math.abs(m.widthMetres - m.heightMetres) < 5);
  });
});

describe('OSM to CityState conversion', () => {
  it('converts roads, rail crossings, water, parks, zones, civic buildings, elevation & attribution', () => {
    const side = sculptSideCount(DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    const elev = new Float32Array(side * side);
    for (let iz = 0; iz < side; iz++) {
      for (let ix = 0; ix < side; ix++) {
        // Gentle 24 m hill rising from west to east
        elev[iz * side + ix] = 10 + (ix / (side - 1)) * 24;
      }
    }

    const { city, summary } = convertOsmToCityState({
      bounds: TEL_AVIV_BOUNDS,
      overpass: buildFixture(),
      elevationMetres: elev,
      cityName: 'Central Tel Aviv',
      cityId: 'osm-test-tlv',
      ownerId: 'player-1',
      now: 1_700_000_000_000,
    });

    assert.equal(city.id, 'osm-test-tlv');
    assert.equal(city.name, 'Central Tel Aviv');
    assert.equal(city.ownerId, 'player-1');
    assert.equal(city.siteId, undefined);
    assert.ok(city.geo);
    assert.ok(Math.abs(city.geo.lat - 32.073) < 0.01);
    assert.ok(Math.abs(city.geo.lon - 34.776) < 0.01);

    // ODbL + Mapzen attribution stored on the town save
    assert.equal(city.mapAttribution?.credit, OSM_ATTRIBUTION_CREDIT);
    assert.equal(city.mapAttribution?.elevationCredit, MAPZEN_ELEVATION_CREDIT);

    // Summary & building types
    assert.ok(summary.roads > 40, 'expected roads placed');
    assert.ok(summary.rails > 10, 'expected rail tracks placed');
    assert.ok(summary.waterCells > 10, 'expected water cells marked');
    assert.ok(summary.parks > 10, 'expected park cells placed');
    assert.ok(summary.buildings > 10, 'expected zone buildings placed');
    assert.ok(summary.civicBuildings >= 1, 'expected civic school placed');
    assert.equal(summary.elevationApplied, true);
    assert.ok(summary.elevationRangeMetres >= 20);

    const types = new Set(city.buildings.map(b => b.type));
    assert.ok(types.has(BuildingType.ROAD_STREET));
    assert.ok(types.has(BuildingType.RAIL_ELECTRIFIED));
    assert.ok(types.has(BuildingType.RAIL_CROSSING), 'expected rail/road crossing');
    assert.ok(types.has(BuildingType.PARK));
    assert.ok(types.has(BuildingType.ZONE_RESIDENTIAL));
    assert.ok(types.has(BuildingType.ZONE_COMMERCIAL));
    assert.ok(types.has(BuildingType.ZONE_INDUSTRIAL));
    assert.ok(types.has(BuildingType.EDU_ELEMENTARY));

    // Density & development level inferred from building:levels
    const highRes = city.buildings.find(b => b.type === BuildingType.ZONE_RESIDENTIAL);
    assert.equal(highRes?.density, ZoneDensity.HIGH);
    assert.equal(highRes?.developmentLevel, 3);

    const medCom = city.buildings.find(b => b.type === BuildingType.ZONE_COMMERCIAL);
    assert.equal(medCom?.density, ZoneDensity.MEDIUM);
    assert.equal(medCom?.developmentLevel, 2);

    // Terrain edits present with both positive hill deltas and negative water-bed deltas
    assert.ok(city.terrainEdits?.deltas && city.terrainEdits.deltas.length > 0);
    let hasPositive = false;
    let hasNegative = false;
    for (let i = 1; i < city.terrainEdits.deltas.length; i += 2) {
      if (city.terrainEdits.deltas[i] > 50) hasPositive = true;
      if (city.terrainEdits.deltas[i] < -20) hasNegative = true;
    }
    assert.ok(hasPositive, 'expected raised hill deltas');
    assert.ok(hasNegative, 'expected depressed water-bed deltas');

    // Serializable as normal JSON save
    const roundTrip = JSON.parse(JSON.stringify(city));
    assert.equal(roundTrip.buildings.length, city.buildings.length);
    assert.equal(roundTrip.grid.length, DEFAULT_GRID_SIZE);
  });

  it('throws a clear error on an empty area', () => {
    assert.throws(
      () =>
        convertOsmToCityState({
          bounds: TEL_AVIV_BOUNDS,
          overpass: { elements: [] },
          cityName: 'Nowhere',
          cityId: 'osm-empty',
          ownerId: 'p1',
        }),
      /No roads, buildings, parks, or water/i,
    );
  });
});

describe('Terrarium elevation math & Overpass client', () => {
  it('decodes Mapzen Terrarium RGB values accurately', () => {
    // Sea level (0 m) is 32768 -> R=128, G=0, B=0
    assert.equal(decodeTerrariumMetres(128, 0, 0), 0);
    // +100 m -> 32868 -> R=128, G=100, B=0
    assert.equal(decodeTerrariumMetres(128, 100, 0), 100);
    // -10 m -> 32758 -> R=127, G=246, B=0
    assert.equal(decodeTerrariumMetres(127, 246, 0), -10);
  });

  it('maps lat/lon to valid tile coordinates', () => {
    const { tx, ty } = latLonToTileFrac(32.073, 34.776, 14);
    assert.ok(tx > 9000 && tx < 10000);
    assert.ok(ty > 6000 && ty < 7000);
  });

  it('builds a valid Overpass QL query containing the bbox and CityZen comment', () => {
    const q = buildOverpassQuery(TEL_AVIV_BOUNDS);
    assert.match(q, /CityZen real-city import/);
    assert.match(q, /way["highway"]/);
    assert.match(q, /way["building"]/);
  });

  it('reports rate-limit and timeout errors clearly from fetchOverpassArea', async () => {
    await assert.rejects(
      () =>
        fetchOverpassArea(TEL_AVIV_BOUNDS, {
          endpoints: ['https://example.invalid/overpass'],
          skipCooldown: true,
          fetchImpl: async () => new Response('rate limited', { status: 429 }),
        }),
      /rate limit/i,
    );

    await assert.rejects(
      () =>
        fetchOverpassArea(TEL_AVIV_BOUNDS, {
          endpoints: ['https://example.invalid/overpass'],
          skipCooldown: true,
          fetchImpl: async () => {
            throw new DOMException('aborted', 'AbortError');
          },
        }),
      /timed out/i,
    );
  });
});


describe('dominant bearing rotation, freeform roads & rail, road parcels, and real OSM street names', () => {
  it('detects dominant street bearing on a rotated 30° street grid and aligns it to CityZen axes', () => {
    const { west, south, east, north } = TEL_AVIV_BOUNDS;
    const cLat = (south + north) / 2;
    const cLon = (west + east) / 2;
    const cosLat = Math.cos((cLat * Math.PI) / 180);
    const rad = (30 * Math.PI) / 180;
    const toLatLon = (rx: number, rz: number) => {
      // Rotate by +30° in local metres
      const dxM = rx * Math.cos(rad) - rz * Math.sin(rad);
      const dzM = rx * Math.sin(rad) + rz * Math.cos(rad);
      return {
        lat: cLat - dzM / 111_320,
        lon: cLon + dxM / (111_320 * cosLat),
      };
    };

    const elements: OverpassResponse['elements'] = [];
    let nid = 1;
    let wid = 1;
    // Build a 30°-rotated street grid (3 parallel streets along X', 3 along Z')
    for (const offset of [-180, 0, 180]) {
      const a = toLatLon(-280, offset);
      const b = toLatLon(280, offset);
      elements.push({ type: 'node', id: nid, lat: a.lat, lon: a.lon });
      elements.push({ type: 'node', id: nid + 1, lat: b.lat, lon: b.lon });
      elements.push({ type: 'way', id: wid++, nodes: [nid, nid + 1], tags: { highway: 'residential', name: `Avenue ${offset}` } });
      nid += 2;

      const c = toLatLon(offset, -280);
      const d = toLatLon(offset, 280);
      elements.push({ type: 'node', id: nid, lat: c.lat, lon: c.lon });
      elements.push({ type: 'node', id: nid + 1, lat: d.lat, lon: d.lon });
      elements.push({ type: 'way', id: wid++, nodes: [nid, nid + 1], tags: { highway: 'residential', name: `Street ${offset}` } });
      nid += 2;
    }

    const detected = computeDominantBearingDeg({ elements }, TEL_AVIV_BOUNDS);
    assert.ok(Math.abs(detected - 30) <= 2, `expected ~30° rotation, got ${detected}°`);

    const { city, summary } = convertOsmToCityState({
      bounds: TEL_AVIV_BOUNDS,
      overpass: { elements },
      cityName: 'Rotated Grid',
      cityId: 'osm-rotated',
      ownerId: 'p1',
    });

    assert.ok(Math.abs(summary.rotationDeg - 30) <= 2);
    // After aligning by ~30°, all 6 grid streets should become axis-aligned tiled roads
    assert.ok(summary.tiledRoads > 100, `expected tiled roads after alignment, got ${summary.tiledRoads}`);
    assert.equal(summary.freeformRoads, 0, 'axis-aligned streets after rotation should stay tiled');
    assert.ok(city.buildings.some(b => b.type === BuildingType.ROAD_STREET && !b.freeformSegments));
  });

  it('converts diagonal roads & rail to smooth freeform segments with simplified vertices and adapts nearby zones to RoadParcels', () => {
    const { west, south, east, north } = TEL_AVIV_BOUNDS;
    const lat = (t: number) => south + (north - south) * t;
    const lon = (t: number) => west + (east - west) * t;

    // Simplify check: noisy 10-point diagonal collapses to 2 vertices
    const noisyDiag = Array.from({ length: 10 }, (_, i) => ({
      x: 10 + i * 3,
      z: 10 + i * 3 + (i % 2 === 0 ? 0.03 : -0.03),
    }));
    const simplified = simplifyPolyline(noisyDiag);
    assert.equal(simplified.length, 2, 'straight diagonal with minor jitter should simplify to 2 vertices');
    assert.equal(isAxisAlignedPolyline(simplified), false);

    // Fixture: strong axis-aligned backbone (locks rotation to 0°) + a 45° diagonal road + a 45° diagonal rail + buildings beside diagonal
    const elements: OverpassResponse['elements'] = [
      // Axis-aligned horizontal streets (keep rotation = 0°)
      { type: 'node', id: 1, lat: lat(0.2), lon: lon(0.05) },
      { type: 'node', id: 2, lat: lat(0.2), lon: lon(0.95) },
      { type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'primary', name: 'King George St', 'name:he': 'המלך ג׳ורג׳' } },

      { type: 'node', id: 3, lat: lat(0.8), lon: lon(0.05) },
      { type: 'node', id: 4, lat: lat(0.8), lon: lon(0.95) },
      { type: 'way', id: 11, nodes: [3, 4], tags: { highway: 'primary' } }, // unnamed road -> should get generated name

      // Axis-aligned vertical street
      { type: 'node', id: 5, lat: lat(0.05), lon: lon(0.2) },
      { type: 'node', id: 6, lat: lat(0.95), lon: lon(0.2) },
      { type: 'way', id: 12, nodes: [5, 6], tags: { highway: 'secondary', name: 'Dizengoff St' } },

      // 45° diagonal road crossing the middle with 5 collinear-ish OSM nodes
      { type: 'node', id: 20, lat: lat(0.25), lon: lon(0.30) },
      { type: 'node', id: 21, lat: lat(0.40), lon: lon(0.45) },
      { type: 'node', id: 22, lat: lat(0.55), lon: lon(0.60) },
      { type: 'node', id: 23, lat: lat(0.70), lon: lon(0.75) },
      { type: 'way', id: 20, nodes: [20, 21, 22, 23], tags: { highway: 'residential', name: 'Ben Zion Blvd' } },

      // Second diagonal road intersecting the first diagonal at node 22 (merged freeform junction!)
      { type: 'node', id: 24, lat: lat(0.70), lon: lon(0.45) },
      { type: 'node', id: 25, lat: lat(0.40), lon: lon(0.75) },
      { type: 'way', id: 21, nodes: [24, 22, 25], tags: { highway: 'residential', name: 'Bograshov St' } },

      // Diagonal rail line
      { type: 'node', id: 30, lat: lat(0.15), lon: lon(0.55) },
      { type: 'node', id: 31, lat: lat(0.45), lon: lon(0.85) },
      { type: 'way', id: 30, nodes: [30, 31], tags: { railway: 'light_rail', electrified: 'yes' } },

      // Residential building right next to the diagonal freeform street (road passes through lat=0.45, lon=0.50)
      { type: 'node', id: 40, lat: lat(0.44), lon: lon(0.45) },
      { type: 'node', id: 41, lat: lat(0.44), lon: lon(0.48) },
      { type: 'node', id: 42, lat: lat(0.47), lon: lon(0.48) },
      { type: 'node', id: 43, lat: lat(0.47), lon: lon(0.45) },
      { type: 'way', id: 40, nodes: [40, 41, 42, 43, 40], tags: { building: 'apartments', 'building:levels': '4' } },
    ];

    const { city, summary } = convertOsmToCityState({
      bounds: TEL_AVIV_BOUNDS,
      overpass: { elements },
      cityName: 'Mixed Streets',
      cityId: 'osm-mixed',
      ownerId: 'p1',
      preferredLang: 'en',
    });

    assert.equal(summary.rotationDeg, 0);
    assert.ok(summary.tiledRoads > 60, 'axis-aligned roads should remain tiled');
    assert.ok(summary.freeformRoads > 15, 'diagonal roads should become freeform');
    assert.ok(summary.freeformRails > 5, 'diagonal rail should become freeform');

    const ffRoads = city.buildings.filter(b => b.type === BuildingType.ROAD_STREET && b.freeformSegments?.length);
    const tiledRoads = city.buildings.filter(b => b.type === BuildingType.ROAD_STREET && !b.freeformSegments);
    const ffRails = city.buildings.filter(b => b.type === BuildingType.RAIL_ELECTRIFIED && b.freeformSegments?.length);
    assert.ok(ffRoads.length > 15);
    assert.ok(tiledRoads.length > 60);
    assert.ok(ffRails.length > 5);

    // Merged junction between Ben Zion Blvd and Bograshov St carries BOTH street names
    const mergedJunction = ffRoads.find(b => b.streetNames && b.streetNames.includes('Ben Zion Blvd') && b.streetNames.includes('Bograshov St'));
    assert.ok(mergedJunction, 'merged freeform junction should preserve both intersecting OSM street names');

    // collectStreets() returns real OSM names for both tiled and freeform streets, and generated name for unnamed road
    const streets = collectStreets(city.buildings, city.streetNaming);
    const streetNameSet = new Set(streets.map(s => s.name));
    assert.ok(streetNameSet.has('King George St'), 'tiled road should carry real OSM name');
    assert.ok(streetNameSet.has('Dizengoff St'), 'vertical tiled road should carry real OSM name');
    assert.ok(streetNameSet.has('Ben Zion Blvd'), 'diagonal freeform road should carry real OSM name');
    assert.ok(streetNameSet.has('Bograshov St'), 'second diagonal freeform road should carry real OSM name');
    // Unnamed road (way 11 at lat 0.8) still receives a generated street name
    const unnamed = streets.find(s => !['King George St', 'Dizengoff St', 'Ben Zion Blvd', 'Bograshov St'].includes(s.name));
    assert.ok(unnamed && unnamed.name.length > 0, 'unnamed road should still get a generated name');

    // streetNamesAt on the merged junction returns both real street names
    const atJunction = streetNamesAt(streets, mergedJunction.position.x, mergedJunction.position.z);
    assert.ok(atJunction.includes('Ben Zion Blvd') && atJunction.includes('Bograshov St'));

    // Language selection helper respects preferredLang
    assert.equal(pickOsmStreetName({ name: 'המלך ג׳ורג׳', 'name:en': 'King George St', 'name:he': 'המלך ג׳ורג׳' }, 'he'), 'המלך ג׳ורג׳');
    assert.equal(pickOsmStreetName({ name: 'המלך ג׳ורג׳', 'name:en': 'King George St', 'name:he': 'המלך ג׳ורג׳' }, 'en'), 'King George St');

    // Building beside the diagonal freeform street was adapted into a RoadParcel
    assert.ok(summary.roadParcels >= 1, 'expected at least 1 zone adapted to a RoadParcel beside freeform street');
    const parcelZone = city.buildings.find(b => b.type === BuildingType.ZONE_RESIDENTIAL && b.parcel);
    assert.ok(parcelZone?.parcel && parcelZone.parcel.boundary.length >= 4);
  });
});

it('128x128 true-scale import maps a ~1.54 km square onto a 128x128 CityState', () => {
  const bounds = squareBoundsAroundCenter(
    { west: 34.765, east: 34.795, south: 32.065, north: 32.095 },
    1536,
  );
  const overpass = {
    elements: [
      { type: 'node' as const, id: 1, lat: bounds.south + 0.002, lon: bounds.west + 0.002 },
      { type: 'node' as const, id: 2, lat: bounds.north - 0.002, lon: bounds.west + 0.002 },
      { type: 'way' as const, id: 10, nodes: [1, 2], tags: { highway: 'primary', name: 'Dizengoff St' } },
    ],
  };
  const res = convertOsmToCityState({
    bounds,
    overpass,
    gridSize: 128,
    cityName: 'Tel Aviv Large',
    cityId: 'osm-128-test',
    ownerId: 'owner-1',
  });
  assert.equal(res.city.grid.length, 128);
  assert.equal(res.city.gridSize, 128);
  assert.ok(res.city.buildings.some(b => b.position.z >= 80), '1.54 km road should extend well past cell 64 on a 128x128 grid');
});
