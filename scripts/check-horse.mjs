// The player gets on a pasture horse (or a camel of the Age of Pyramids), rides it at every gait, jumps the fence and gets down, in the real game.
// With Vite running: node scripts/check-horse.mjs [camel]
// Env: QA_URL (default http://127.0.0.1:5173), CHROME_PATH, QA_OUTPUT (a folder for screenshots).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const KIND = process.argv[2] === 'camel' ? 'camel' : 'horse', TROT = KIND === 'camel' ? 'pace' : 'trot';
const { chromium } = await import('playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  await page.routeWebSocket('**', socket => socket.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.__horseQA = {
        ready: () => !!gameClient,
        seed: async () => {
          const { CityRoom, createEmptyGrid } = await import('/@fs${root}/shared/src/index.ts');
          const city = new CityRoom('horse-qa', 'Horse QA', playerId, 'QA').state;
          if ('${KIND}' === 'camel') {
            await cartsReady;
            city.cultureId = 'age-of-pyramids';
          }
          city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 1;
          const put = (type, x, z, extra) => {
            const b = { id: type + x + '-' + z, type, position: { x, z }, placedBy: playerId, placedAt: 0, ...extra };
            city.buildings.push(b);
            const w = extra?.farm?.w ?? 1, d = extra?.farm?.d ?? 1;
            for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) Object.assign(city.grid[x + i][z + j], { buildingId: b.id });
          };
          for (let x = 10; x <= 40; x++) put('road_street', x, 25);
          put('zone_agriculture', 20, 26, { developmentLevel: 1, farm: { use: 'horse', w: 6, d: 6 } });
          gameClient.callbacks.onCityState(city, []);
        },
        herd: () => exploreMode.world.horses.pastures.nearestHorse(23, 29, 9)?.kind !== undefined
          && [...exploreMode.world.horses.pastures.horses()].some(({ animal }) => animal.model === '${KIND}'),
        start: () => exploreMode.start('walk', cityState, { x: 25.5, z: 25.2 }, { yaw: 0 }),
        startMounted: () => exploreMode.start('horse', cityState, { x: 30.5, z: 25.5 }),
        dressed: () => !!exploreMode.traveller?.avatar?.figure,
        /** Stands the player at a horse's side; in the middle of the pasture, so there is a run at the fence. */
        walkUp: () => {
          const t = exploreMode.traveller;
          const p = exploreMode.world.horses.pastures, herd = [...p.horses()];
          const { animal: beast, id } = herd.find(({ animal }) => animal.model === '${KIND}');
          for (const { animal } of herd) if (animal !== beast) Object.assign(animal, { x: 25.5, z: 31.4, wait: 99 });
          beast.x = 23; beast.z = 29.4; beast.heading = Math.PI / 2; beast.wait = 99;
          t.x = 23 - 0.15; t.z = 29.4; t.yaw = t.heading = 0;
          return id;
        },
        press: name => { exploreMode[name] = true; },
        hold: keys => { Object.assign(exploreMode.keys, { forward: false, back: false, left: false, right: false, shift: false, action: false }, keys); },
        place: (x, z, yaw) => { const t = exploreMode.traveller; Object.assign(t, { x, z, yaw, v: 0 }); },
        fresh: () => { exploreMode.traveller.wind = 1; },
        look: (yaw, pitch, zoom) => { exploreMode.orbit.yaw = yaw; exploreMode.orbit.pitch = pitch; exploreMode.orbit.zoom = zoom; exploreMode.orbit.sinceDrag = -1e9; },
        away: () => [...exploreMode.world.horses.pastures.animalGroups.values()].flatMap(g => g.animals).filter(a => a.away).length,
        state: () => { const t = exploreMode.traveller; return { kind: t?.kind, x: t?.x, z: t?.z, yaw: t?.yaw, v: t?.v, y: t?.object.position.y,
          busy: t?.busy, jumping: t?.jumping, prompt: t?.prompt?.(), gauge: t?.gauge?.()[1], riders: t?.rider ? 1 : 0,
          loose: !!exploreMode.horses.loose, frame: t?.mounting?.elapsed ?? null }; },
      };
    ` });
  });
  const q = (name, ...args) => page.evaluate(([n, a]) => window.__horseQA[n](...a), [name, args]);
  const until = (test, arg) => page.waitForFunction(test, arg);
  const shot = name => process.env.QA_OUTPUT ? page.screenshot({ path: `${process.env.QA_OUTPUT}/${KIND}-${name}.png` }) : null;
  await page.goto(`${process.env.QA_URL || 'http://127.0.0.1:5173'}?world=horse-qa`);
  await until(() => window.__horseQA?.ready());
  await q('seed');
  assert.ok(await q('start'), 'the trip starts');
  await until(() => window.__horseQA.dressed() && window.__horseQA.herd());
  await page.waitForTimeout(1500);

  // Up to a horse in the pasture, and on.
  await q('walkUp');
  await until(() => window.__horseQA.state().prompt?.startsWith('E: ride this'));
  assert.equal((await q('state')).prompt, `E: ride this ${KIND}`);
  await shot('beside');
  await q('press', 'usePending');
  await until(() => window.__horseQA.state().kind === 'horse');
  assert.equal(await q('away'), 1, 'it has left the herd');
  await q('look', -1.4, 0.05, 0.75);
  for (const [at, name] of [[0.25, 'reach'], [0.6, 'step'], [0.85, 'rise'], [1.1, 'swing'], [1.35, 'over']]) {
    await until(t => { const s = window.__horseQA.state(); return s.frame === null || s.frame >= t; }, at);
    await shot(name);
  }
  await until(() => !window.__horseQA.state().busy);
  await page.waitForTimeout(400);
  await shot('mounted');
  await q('look', 1.9, 0, 0.8);

  // Straight at the fence: it takes it in its stride.
  const before = await q('state');
  await q('hold', { forward: true });
  await until(() => window.__horseQA.state().jumping);
  await page.waitForTimeout(230);
  await shot('jump');
  const up = await q('state');
  assert.ok(up.y > before.y + 0.05, `off the ground over the fence: ${up.y} from ${before.y}`);
  await until(() => !window.__horseQA.state().jumping);
  assert.ok((await q('state')).z < 27.57, 'and out of the pasture');

  // Along the street at every gait.
  await q('place', 12, 25.5, 0);
  await until(trot => window.__horseQA.state().gauge.endsWith(trot), TROT);
  await page.waitForTimeout(700);
  await shot('trot');
  await q('fresh');
  await q('hold', { forward: true, shift: true });
  await until(() => window.__horseQA.state().gauge.endsWith('canter'));
  await page.waitForTimeout(300);
  await shot('canter');
  await until(top => window.__horseQA.state().gauge.endsWith('gallop') && window.__horseQA.state().v > top, KIND === 'camel' ? 1.05 : 1.15);
  await shot('gallop');
  await q('look', 0, 0, 1);
  await page.waitForTimeout(700);
  await shot('behind');

  // Asked to get down at speed it pulls up first; then the horse waits.
  await q('hold', {});
  await q('press', 'usePending');
  await until(() => Math.abs(window.__horseQA.state().v) < 0.02);
  await q('press', 'usePending');
  await until(() => window.__horseQA.state().kind === 'walk');
  const down = await q('state');
  assert.ok(down.loose, 'the horse stands where it was left');
  await page.waitForTimeout(600);
  await shot('left');
  await until(() => window.__horseQA.state().prompt?.startsWith('E: ride this'));
  await q('press', 'usePending');
  await until(() => window.__horseQA.state().kind === 'horse' && !window.__horseQA.state().busy);
  assert.equal((await q('state')).loose, false);

  // Ending the trip puts it back in its pasture; and a trip can start in the saddle.
  await page.evaluate(() => { const b = document.querySelector('.drive-exit'); b.blur(); });
  await page.keyboard.press('Escape');
  await until(() => !window.__horseQA.state().kind);
  assert.equal(await q('away'), 0, 'back among the herd');
  assert.ok(await q('startMounted'), 'a trip on horseback starts');
  assert.equal((await q('state')).riders, 1);
  assert.deepEqual(errors, []);
  console.log('The player mounts, rides, jumps, gets down and rides off again.');
} finally {
  await browser.close();
}
