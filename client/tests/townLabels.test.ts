import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityRoom, getSite, type CityState, type WorldCityEntry, type WorldState } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });

/** As much of an element as the labels use. */
class FakeElement {
  children: FakeElement[] = []; parent: FakeElement | null = null;
  className = ''; textContent = ''; title = ''; type = ''; hidden = false; style: Record<string, string> = {}; dataset: Record<string, string> = {}; innerHTML = '';
  offsetWidth = 120; offsetHeight = 40;
  classes = new Set<string>(); listeners = new Map<string, (event: unknown) => void>();
  classList = { toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
  append(...nodes: FakeElement[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  setAttribute() {}
  addEventListener(name: string, run: (event: unknown) => void) { this.listeners.set(name, run); }
}
(globalThis as { document?: unknown }).document = { createElement: () => new FakeElement() };
const { TownLabels, spreadApart, zonesInDemand, zoningCircle } = await import('../src/ui/TownLabels.ts');

const SITE = 'jezreel-valley';
function fixture() {
  const city = new CityRoom('home', 'Home', 'me', 'Me', undefined, SITE).state as CityState;
  const town = (cityId: string, tx: number, tz: number, population: number, siteId: string = SITE) => ({
    cityId, siteId, tile: { tx, tz }, name: `Town ${cityId}`, population, ownerId: 'me', ownerName: 'Me', happiness: 50, position: getSite(SITE)!.position,
  }) as WorldCityEntry;
  const world = { cities: [town('home', 0, 0, 1), town('west', -1, 0, 12345), town('far', 2, 2, 0), town('abroad', 0, 0, 9, 'tel-aviv-coast')] } as WorldState;
  const calls: string[] = [];
  const parent = new FakeElement();
  const labels = new TownLabels(parent as unknown as HTMLElement, {
    onTravel: t => calls.push(t.cityId), onHome: () => calls.push('look home'), groundHeight: () => 0, onWheel: () => calls.push('wheel'),
  });
  const buttons = () => parent.children[0].children;
  const texts = () => buttons().map(b => b.children.slice(1, 3).map(c => c.textContent).join(': '));
  return { city, world, labels, calls, parent, buttons, texts };
}

test('each town of the region is named with how many live there, and a click opens it', () => {
  const f = fixture();
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(f.texts(), ['Town home: 1 citizen', `Town west: ${(12345).toLocaleString()} citizens`, 'Town far: 0 citizens']);
  for (const button of f.buttons()) button.listeners.get('click')!({});
  assert.deepEqual(f.calls, ['look home', 'west', 'far']);
});

test('a town nobody lives in shows how many work there', () => {
  const f = fixture();
  const [, west, far] = f.world.cities;
  west.workers = 500;
  far.workers = 4321;
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(f.texts().slice(1), [`Town west: ${(12345).toLocaleString()} citizens`, `Town far: ${(4321).toLocaleString()} workers`]);
  far.workers = 1;
  f.labels.setTowns(f.city, f.world);
  assert.equal(f.texts()[2], 'Town far: 1 worker');
  far.population = 2;
  f.labels.setTowns(f.city, f.world);
  assert.equal(f.texts()[2], 'Town far: 2 citizens');
});

test('counts follow the world, and towns that go take their labels with them', () => {
  const f = fixture();
  f.labels.setTowns(f.city, f.world);
  const [, west] = f.buttons();
  f.world.cities[1].population = 20;
  f.labels.setTowns(f.city, { ...f.world, cities: f.world.cities.slice(0, 2) });
  assert.deepEqual(f.texts(), ['Town home: 1 citizen', 'Town west: 20 citizens']);
  assert.equal(f.buttons()[1], west, 'the same button, so a click on it is never lost');
  f.labels.setTowns(f.city, { ...f.world, cities: f.world.cities.slice(0, 1) });
  assert.equal(f.buttons().length, 0, 'a lone town needs no label');
});

test('a label has a dot for each zone in demand and a circle of how the land is zoned', () => {
  const f = fixture();
  const west = f.world.cities[1];
  west.demand = { residential: 0.8, commercial: 0.1, industrial: 0.5 };
  west.zoning = { residential: 50, commercial: 25, industrial: 0, unzoned: 25 };
  f.labels.setTowns(f.city, f.world);
  const [home, button] = f.buttons();
  const shown = (b: FakeElement) => b.children[3].children.map(dot => !dot.hidden);
  assert.deepEqual(shown(button), [true, false, true]);
  assert.equal(button.children[4].hidden, false);
  assert.equal(button.children[4].style.background, 'conic-gradient(#66BB6A 0.0% 50.0%, #42A5F5 50.0% 75.0%, #8A9590 75.0% 100.0%)');
  assert.equal(button.title, 'Go to Town west\nIn demand: residential, industrial\nLand: 50% residential, 25% commercial, 25% unzoned');
  assert.deepEqual(shown(home), [false, false, false], 'nothing known, nothing shown');
  assert.equal(home.children[4].hidden, true);
  button.title = 'untouched';
  west.demand = { residential: 0.7, commercial: 0.2, industrial: 0.6 };
  f.labels.setTowns(f.city, f.world);
  assert.equal(button.title, 'untouched', 'the same zones in demand, so nothing is drawn again');
  west.demand = { residential: -1, commercial: 0.9, industrial: 0 };
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(shown(button), [false, true, false]);
  assert.deepEqual(zonesInDemand(home as unknown as WorldCityEntry), []);
  assert.equal(zoningCircle({ residential: 0, commercial: 0, industrial: 0, unzoned: 0 }), null);
});

test('a label warns of each utility in trouble until it is put right', () => {
  const f = fixture();
  const west = f.world.cities[1];
  west.utilityWarnings = { power: 'alert', sewage: 'warn' };
  f.labels.setTowns(f.city, f.world);
  const [home, button] = f.buttons();
  const shown = (b: FakeElement) => b.children[5].children.map(icon => icon.hidden ? null : icon.dataset.status);
  assert.deepEqual(shown(button), ['alert', null, 'warn']);
  assert.equal(button.title, 'Go to Town west\nBuildings without power\nSewage treatment is nearly full');
  assert.deepEqual(shown(home), [null, null, null], 'nothing known, nothing shown');
  west.utilityWarnings = { power: 'warn' };
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(shown(button), ['warn', null, null]);
  west.utilityWarnings = {};
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(shown(button), [null, null, null]);
});

test('a badge marks the towns Auto maintain runs in by itself', () => {
  const f = fixture();
  f.world.cities[2].ownerId = 'friend';
  const shown = () => f.buttons().map(b => !b.children[6].hidden);
  f.labels.setTowns(f.city, f.world, town => town.ownerId === 'me');
  assert.deepEqual(shown(), [true, true, false], 'only the player\'s own');
  assert.equal(f.buttons()[1].title, 'Go to Town west\nAuto maintain is running here');
  f.labels.setTowns(f.city, f.world, town => town.cityId === f.world.cities[1].cityId);
  assert.deepEqual(shown(), [false, true, false], 'only the towns it is turned on in');
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual(shown(), [false, false, false]);
});

test('labels show only when zoomed out, without flickering at the limit', () => {
  const f = fixture();
  assert.equal(f.labels.setViewHeight(120), false, 'no towns yet');
  f.labels.setTowns(f.city, f.world);
  assert.deepEqual([50, 60, 70, 60, 50].map(h => f.labels.setViewHeight(h)), [false, false, true, true, false]);
  assert.equal(f.parent.children[0].hidden, true);
});

test('a label stands over its town, or at the edge nearest a town out of view', () => {
  const f = fixture();
  f.labels.setTowns(f.city, f.world);
  f.labels.setViewHeight(100);
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 1500, bottom: 900, width: 1500, height: 900 }) } as HTMLCanvasElement;
  const camera = new THREE.PerspectiveCamera(40, 1500 / 900, 1, 3000);
  const at = (i: number) => f.buttons()[i].style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number);
  const look = (x: number, y: number, z: number) => { camera.position.set(x, y, z); camera.lookAt(32, 0, 32); camera.updateMatrixWorld(); f.labels.update(camera, canvas); };
  look(32, 200, 33);
  assert.ok(Math.abs(at(0)[0] - 750) < 1 && at(0)[1] > 400 && at(0)[1] < 450, at(0).join());
  assert.ok(at(1)[0] < at(0)[0], 'west is to the left');
  assert.ok(!f.buttons()[1].classes.has('is-away'));
  // Standing between home and the far town, looking home: that town is behind.
  look(60, 10, 60);
  assert.ok(f.buttons()[2].classes.has('is-away'));
  for (let i = 0; i < 3; i++) assert.ok(at(i)[0] >= 170 && at(i)[0] <= 1330 && at(i)[1] >= 150 && at(i)[1] <= 810, at(i).join());
});

test('labels move apart only where they would overlap', () => {
  const box = (x: number, y: number) => ({ x, y, width: 100, height: 40 });
  const placed = spreadApart([box(200, 200), box(210, 205), box(220, 195), box(500, 200)], 0, 1000);
  assert.deepEqual([placed[0].y, placed[3].y], [200, 200]);
  assert.deepEqual(placed.map(p => p.x), [200, 210, 220, 500]);
  const near = placed.slice(0, 3).map(p => p.y).sort((a, b) => a - b);
  assert.deepEqual(near, [154, 200, 246]);
  assert.equal(spreadApart([box(0, 10), box(0, 10)], 10, 100)[1].y, 56, 'never past the edge');
});

test('the expand buttons go when zoomed far out, without flickering at the limit', async () => {
  const { tooFarToExpand } = await import('../src/ui/TerritoryControls.ts');
  let far = false;
  assert.deepEqual([60, 120, 125, 118, 320, 110, 118].map(h => far = tooFarToExpand(h, far)), [false, false, true, true, true, false, false]);
});

test('an expand button has a border to cross only while that border is on screen', async () => {
  const { borderInView } = await import('../src/ui/TerritoryControls.ts');
  const { CELL_SIZE, DEFAULT_GRID_SIZE } = await import('@cityzen/shared');
  const size = DEFAULT_GRID_SIZE * CELL_SIZE;
  const inView = (height: number, x: number, z: number) => {
    const half = height / 2;
    const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 1000);
    camera.position.set(x + 200, 200, z + 200);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    return (['north', 'east', 'south', 'west'] as const).filter(d => borderInView(d, camera, () => 0));
  };
  assert.deepEqual(inView(size * 2, size / 2, size / 2), ['north', 'east', 'south', 'west']);
  assert.deepEqual(inView(size / 5, size / 2, size / 2), [], 'zoomed in on the middle');
  assert.deepEqual(inView(size / 5, size, size / 2), ['east'], 'zoomed in on one border');
});
