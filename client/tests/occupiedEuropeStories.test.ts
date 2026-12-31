import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PngCartAPI, PngCartDLC } from '../src/cart/dlcManager.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  BuildingType,
  applyStoryEventChoice,
  createInitialHistoryProgress,
  evaluateAllMissions,
  getApplicableMissions,
  getApplicableStoryEvents,
  stepCityHistory,
  validateCultureConfig,
} = await import('@cityzen/shared');
type CityState = import('@cityzen/shared').CityState;
type CultureConfig = import('@cityzen/shared').CultureConfig;
type CityHistoryProgress = import('@cityzen/shared').CityHistoryProgress;
type Zone = 'residential' | 'commercial' | 'industrial' | 'agriculture';

const { DLCManager, validateDLCPack } = await import('../src/cart/dlcManager.ts');
const { readCartBundle } = await import('../src/cart/cartFile.ts');
const { getCulture, setActiveCulture } = await import('../src/cart/cultureRegistry.ts');

const dlcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dlc');
const dir = path.join(dlcRoot, 'occupied-europe');
const pack = JSON.parse(readFileSync(path.join(dir, 'pack.json'), 'utf8'));
const culture = pack.cultures[0] as CultureConfig;
const readCulture = (id: string): CultureConfig =>
  JSON.parse(readFileSync(path.join(dlcRoot, id, 'pack.json'), 'utf8')).cultures[0];

function makeCity(): CityState {
  return {
    id: 'test-poland',
    name: 'Wilno',
    cultureId: 'occupied-europe',
    buildings: [],
    resources: { population: 0, happiness: 60, money: 75000000 },
    clock: { gameYear: 1, gameMonth: 1, gameDay: 1, tick: 0 },
  } as unknown as CityState;
}

test('occupied-europe scenarios validate and contain no external prerequisites', () => {
  const files = readdirSync(path.join(dir, 'models')).map(f => 'models/' + f);
  assert.deepEqual(validateCultureConfig(culture, new Set<string>(Object.values(BuildingType)), files), []);
  assert.deepEqual(validateDLCPack(pack, files), []);
  assert.equal(pack.module, undefined);
  assert.equal(existsSync(path.join(dir, 'plugin.js')), false);

  const scenarios = culture.scenarios ?? [];
  assert.deepEqual(scenarios.map(s => s.id), ['occupied-europe-town-1930', 'occupied-europe-rudniki-line']);
  for (const sc of scenarios) {
    const missions = getApplicableMissions(culture, sc.id);
    assert.ok(missions.length > 0);
    assert.equal(missions.length, sc.missionIds.length);
    const missionIds = new Set(missions.map(m => m.id));
    const events = getApplicableStoryEvents(culture, sc.id);
    const eventIds = new Set(events.map(e => e.id));
    assert.deepEqual([...eventIds].sort(), [...(sc.eventIds ?? [])].sort());

    missions.forEach((m, index) => {
      assert.equal(m.scenarioId, sc.id);
      for (const pre of m.prerequisiteMissionIds ?? []) {
        assert.ok(missionIds.has(pre), m.id + ' prerequisite ' + pre);
        assert.ok(sc.missionIds.indexOf(pre) < index, m.id + ' prerequisite must come earlier');
      }
      if (m.reward?.triggerEventId) assert.ok(eventIds.has(m.reward.triggerEventId));
      for (const o of m.objectives) {
        if (o.kind === 'story_choice') assert.ok(eventIds.has(o.eventId), o.id);
      }
    });
    for (const e of events) {
      if (e.scenarioId) assert.equal(e.scenarioId, sc.id);
      if (e.trigger.kind === 'mission_completed') assert.ok(missionIds.has(e.trigger.missionId));
      if (e.trigger.kind === 'choice_made') assert.ok(eventIds.has(e.trigger.eventId));
    }
    for (const fid of sc.factIds ?? []) assert.ok(culture.facts?.some(f => f.id === fid), fid);
    if (sc.nextScenarioId) assert.ok(scenarios.some(s => s.id === sc.nextScenarioId));
  }

  const sources = (culture.facts ?? []).map(f => f.sourceUrl);
  for (const url of [
    'https://encyclopedia.ushmm.org/content/en/article/abba-kovner',
    'https://encyclopedia.ushmm.org/content/en/article/vitka-kempner',
    'https://yadvashem.org/vilna/during/partisans/rudniki-forest.html',
  ]) assert.ok(sources.includes(url), url);
  assert.equal(JSON.stringify(culture).includes('Campaign: Resistance'), false);
});

const zoneTypes: Record<Zone, string> = {
  residential: 'zone_residential',
  commercial: 'zone_commercial',
  industrial: 'zone_industrial',
  agriculture: 'zone_agriculture',
};

for (const sc of culture.scenarios ?? []) {
  for (const branch of [0, 1]) {
    test(sc.title + ' plays through the history engine (branch ' + (branch + 1) + ')', () => {
      const city = makeCity();
      let progress: CityHistoryProgress = createInitialHistoryProgress(culture, sc.id);
      let step = stepCityHistory(city, culture, progress);
      progress = step.progress;
      const seen = new Set(step.newlyTriggeredEvents.map(e => e.id));
      assert.equal(step.newlyCompletedMissions.length, 0);

      for (const missionId of sc.missionIds) {
        const mission = culture.missions!.find(m => m.id === missionId)!;
        const evaluation = evaluateAllMissions(city, culture, progress).find(e => e.mission.id === missionId)!;
        assert.equal(evaluation.status, 'active');

        for (const o of mission.objectives) {
          if (o.kind === 'build' || o.kind === 'zone_count') {
            const type = o.kind === 'build' ? o.buildingType : zoneTypes[o.zone];
            while (city.buildings.filter(b => b.type === type).length < (o.count ?? 1)) {
              city.buildings.push({ id: 'b' + city.buildings.length, type } as unknown as CityState['buildings'][number]);
            }
          } else if (o.kind === 'reach_year') {
            city.clock.gameYear = Math.max(city.clock.gameYear, o.gameYear);
          } else if (o.kind === 'story_choice') {
            // A decision cannot complete the mission before the player makes it.
            progress = stepCityHistory(city, culture, progress).progress;
            assert.equal(progress.completedMissionIds.includes(missionId), false);
          }
        }

        for (let i = 0; i < 20; i++) {
          step = stepCityHistory(city, culture, progress);
          progress = step.progress;
          for (const e of step.newlyTriggeredEvents) seen.add(e.id);
          const waiting = new Set(mission.objectives.flatMap(o => o.kind === 'story_choice' ? [o.eventId] : []));
          const pending = getApplicableStoryEvents(culture, sc.id).find(
            e => progress.triggeredEventIds.includes(e.id) && e.choices?.length && !progress.eventChoices?.[e.id]
              && (waiting.has(e.id) || (waiting.has('oe-r-ev-supply') && e.id === 'oe-r-ev-passenger')),
          );
          if (pending) {
            const choices = pending.choices!;
            progress = applyStoryEventChoice(culture, progress, pending.id, choices[Math.min(branch, choices.length - 1)].id).progress;
          } else if (!step.changed) break;
        }
        assert.ok(progress.completedMissionIds.includes(missionId), 'mission should complete: ' + missionId);
      }

      for (const id of sc.eventIds ?? []) assert.ok(seen.has(id), 'event should fire: ' + id);
      assert.deepEqual(progress.completedMissionIds, sc.missionIds);
    });
  }
}

test('the supplied trains appear in order and the passenger train decision comes first', () => {
  const sc = 'occupied-europe-rudniki-line';
  const city = makeCity();
  const initial = createInitialHistoryProgress(culture, sc);
  const planted = {
    ...initial,
    completedMissionIds: ['oe-rudniki-camp', 'oe-rudniki-approach', 'oe-rudniki-plant'],
    triggeredEventIds: ['oe-r-ev-start', 'oe-r-ev-cross', 'oe-r-ev-plant'],
  };
  let result = stepCityHistory(city, culture, planted);
  assert.deepEqual(result.newlyTriggeredEvents.map(e => e.id), ['oe-r-ev-passenger']);
  result = stepCityHistory(city, culture, result.progress);
  assert.equal(result.progress.triggeredEventIds.includes('oe-r-ev-supply'), false);
  const chosen = applyStoryEventChoice(culture, result.progress, 'oe-r-ev-passenger', 'hold-fire').progress;
  result = stepCityHistory(city, culture, chosen);
  assert.deepEqual(result.newlyTriggeredEvents.map(e => e.id), ['oe-r-ev-supply']);
});

test('the packed cart contains the converted stories and no campaign plugin', async () => {
  const cart = await readCartBundle(new Uint8Array(readFileSync(path.join(dir, 'cityzen-culture-occupied-europe.cart.png'))));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(cart.files['pack.json'])), pack);
  assert.equal(cart.files['plugin.js'], undefined);
  assert.deepEqual(validateDLCPack(pack, Object.keys(cart.files)), []);
});

test('mounting occupied-europe creates no campaign UI in any era and preserves other intros', async () => {
  const created: string[] = [];
  const previousDocument = (globalThis as any).document;
  const fakeDocument = {
    createElement(tag: string) {
      created.push(tag);
      return { style: {}, setAttribute() {}, append() {}, appendChild() {}, remove() {} };
    },
    body: { append(el: any) { created.push(String(el?.id ?? 'body-child')); } },
    getElementById() { return null; },
  };
  (globalThis as any).document = fakeDocument;

  const greecePack = JSON.parse(readFileSync(path.join(dlcRoot, 'ancient-greece', 'pack.json'), 'utf8'));
  const packs: Record<string, any> = { '/oe/pack.json': pack, '/gr/pack.json': greecePack };
  const dlcs: PngCartDLC[] = [
    { id: 'cityzen-culture-occupied-europe', title: 'Poland, 1930s', base: '/oe/', files: ['pack.json', ...readdirSync(path.join(dir, 'models')).map(f => 'models/' + f)] },
    { id: 'cityzen-culture-ancient-greece', title: 'Ancient Greece', base: '/gr/', files: readdirSync(path.join(dlcRoot, 'ancient-greece'), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(path.join(dlcRoot, 'ancient-greece'), path.join(e.parentPath, e.name)).split(path.sep).join('/')) },
  ];
  const api: PngCartAPI = {
    dlcs,
    getDLC: id => dlcs.find(d => d.id === id) ?? null,
    onDLCChange: () => () => {},
  };
  const imported: string[] = [];
  const mgr = new DLCManager({
    fetchFn: (async (url: string | URL | Request) => {
      const data = packs[String(url)];
      return data ? new Response(JSON.stringify(data), { status: 200 }) : new Response('not found', { status: 404 });
    }) as typeof fetch,
    importFn: async url => {
      imported.push(url);
      return {
        activate() {
          const el = document.createElement('button');
          el.id = 'occupied-europe-open';
          document.body.append(el);
        },
      };
    },
  });

  try {
    for (const active of [ 'modern', 'ancient-greece', 'occupied-europe' ]) {
      await mgr.start(api);
      if (active === 'modern') {
        const { DEFAULT_CULTURE_ID } = await import('@cityzen/shared');
        setActiveCulture(DEFAULT_CULTURE_ID);
      } else {
        assert.ok(getCulture(active), active + ' should be mounted');
        setActiveCulture(active);
      }
      assert.deepEqual(imported, []);
      assert.equal(created.includes('occupied-europe-open'), false);
      mgr.stop();
    }

    // An older copy saved in the browser must not bring the retired button back.
    packs['/oe/pack.json'] = { ...pack, module: 'plugin.js' };
    setActiveCulture('ancient-greece');
    await mgr.start(api);
    assert.deepEqual(imported, []);

    // Other packs can still use the generic plugin mechanism.
    packs['/gr/pack.json'] = { ...greecePack, module: 'plugin.js' };
    await mgr.start(api);
    assert.equal(imported.length, 1);
    assert.ok(imported[0].startsWith('/gr/'));

    const others = readdirSync(dlcRoot, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name !== 'occupied-europe' && existsSync(path.join(dlcRoot, e.name, 'pack.json')));
    for (const other of others) {
      const data = JSON.parse(readFileSync(path.join(dlcRoot, other.name, 'pack.json'), 'utf8'));
      for (const c of (data.cultures ?? []) as CultureConfig[]) {
        const result = stepCityHistory(makeCity(), c, createInitialHistoryProgress(c));
        assert.equal(result.newlyTriggeredEvents.some(e => e.id.startsWith('oe-')), false, c.id);
        assert.equal(getApplicableMissions(c).some(m => m.id.startsWith('oe-')), false, c.id);
      }
    }
    const greece = readCulture('ancient-greece');
    const intro = stepCityHistory(makeCity(), greece, createInitialHistoryProgress(greece));
    assert.ok(intro.newlyTriggeredEvents.some(e => e.title === 'Founding of the Polis'));
  } finally {
    mgr.stop();
    await mgr.unmount('cityzen-culture-occupied-europe', false);
    await mgr.unmount('cityzen-culture-ancient-greece', false);
    const { DEFAULT_CULTURE_ID } = await import('@cityzen/shared');
    setActiveCulture(DEFAULT_CULTURE_ID);
    if (previousDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = previousDocument;
  }
});
