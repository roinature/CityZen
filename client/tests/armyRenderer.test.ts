import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { ArmyUnit, CityState } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && (context.parentURL?.includes('/client/src/') || context.parentURL?.includes('/shared/src/'))) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
};

const { ArmyRenderer } = await import('../src/world/ArmyRenderer.ts');
const { EXPLORE_HUMAN_HEIGHT } = await import('../src/world/HumanScale.ts');
const { HORSE_HEIGHT } = await import('../src/world/GrazingAnimals.ts');

function makeUnit(overrides: Partial<ArmyUnit>): ArmyUnit {
  return {
    id: 'u1',
    type: 'footman',
    role: 'infantry',
    faction: 'enemy',
    x: 10,
    z: 10,
    heading: 0,
    hp: 100,
    maxHp: 100,
    attack: 10,
    defense: 5,
    range: 1,
    speed: 1,
    attackCooldown: 0,
    veterancy: 0,
    order: { kind: 'idle' },
    ...overrides,
  };
}

function makeCity(units: ArmyUnit[]): CityState {
  return {
    buildings: [],
    warfare: {
      units,
      enemyCamps: [],
      rallyPoints: {},
    },
  } as unknown as CityState;
}

test('ArmyRenderer renders infantry and cavalry at explore-mode human and horse scale', () => {
  const scene = new THREE.Scene();
  const renderer = new ArmyRenderer(scene);
  renderer.setWorldGroundResolver(() => 0);

  const infantry = makeUnit({ id: 'inf1', type: 'footman', role: 'infantry', faction: 'enemy', x: 10, z: 10 });
  const cavalry = makeUnit({ id: 'cav1', type: 'scout_rider', role: 'cavalry', faction: 'enemy', x: 12, z: 10 });
  const ram = makeUnit({ id: 'ram1', type: 'battering_ram', role: 'siege', faction: 'player', x: 14, z: 10 });

  const city = makeCity([infantry, cavalry, ram]);
  renderer.sync(city, 0.016);

  // Move units one frame to exercise walk + gallop animation paths
  infantry.x += 0.05;
  cavalry.x += 0.1;
  ram.x += 0.02;
  renderer.sync(city, 0.016);

  // Group children: [rallyMarkers, infGroup, cavGroup, ramGroup]
  assert.equal(renderer.group.children.length, 4);

  const infGroup = renderer.group.children[1];
  const cavGroup = renderer.group.children[2];
  const ramGroup = renderer.group.children[3];

  // Check bounding boxes match explore scale (not the old 0.6..1.0 giant box scale)
  const infBox = new THREE.Box3().setFromObject(infGroup);
  const cavBox = new THREE.Box3().setFromObject(cavGroup);
  const ramBox = new THREE.Box3().setFromObject(ramGroup);

  const infHeight = infBox.max.y - infBox.min.y;
  const cavHeight = cavBox.max.y - cavBox.min.y;
  const ramHeight = ramBox.max.y - ramBox.min.y;

  // Infantry (including HP bar above head) should be close to explore human height (~0.156..0.25)
  assert.ok(infHeight >= EXPLORE_HUMAN_HEIGHT * 0.9 && infHeight <= EXPLORE_HUMAN_HEIGHT * 2.0, `infantry height ${infHeight} out of explore-scale range`);

  // Cavalry (horse + rider + HP bar) should be proportional to HORSE_HEIGHT + rider (~0.2..0.42), never the old ~1.55
  assert.ok(cavHeight >= HORSE_HEIGHT * 0.9 && cavHeight <= HORSE_HEIGHT * 2.4, `cavalry height ${cavHeight} out of explore-scale range`);

  // Battering ram should be proportional (~0.22..0.35), never the old ~1.35
  assert.ok(ramHeight >= EXPLORE_HUMAN_HEIGHT * 1.1 && ramHeight <= EXPLORE_HUMAN_HEIGHT * 2.6, `ram height ${ramHeight} out of explore-scale range`);

  // Removing dead units cleans them out of the scene group
  renderer.sync(makeCity([]), 0.016);
  assert.equal(renderer.group.children.length, 1);
});

test('ArmyRenderer shows a ballista of siege-engine size straight away', () => {
  const renderer = new ArmyRenderer(new THREE.Scene());
  renderer.setWorldGroundResolver(() => 0);
  renderer.sync(makeCity([makeUnit({ id: 'bal1', type: 'ballista', role: 'siege', faction: 'player' })]), 0.016);
  const size = new THREE.Box3().setFromObject(renderer.group.children[1]).getSize(new THREE.Vector3());
  assert.ok(size.y > EXPLORE_HUMAN_HEIGHT && size.y < EXPLORE_HUMAN_HEIGHT * 2.2, `height ${size.y}`);
});
