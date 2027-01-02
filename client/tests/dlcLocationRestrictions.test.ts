import { registerHooks } from 'node:module';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EARTH_SITES,
  filterSitesForCulture,
  formatLocationRestriction,
  getSite,
  hasLocationRestriction,
  isSiteAllowedForCulture,
  validateCultureConfig,
  type CultureConfig,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };

describe('DLC geographic location restrictions', () => {
  it('treats cultures without allowedLocations as unrestricted', () => {
    const modern: CultureConfig = { id: 'modern', name: 'Modern' };
    assert.equal(hasLocationRestriction(modern), false);
    assert.equal(formatLocationRestriction(modern.allowedLocations), '');
    assert.equal(filterSitesForCulture(EARTH_SITES, modern).length, EARTH_SITES.length);
    for (const site of EARTH_SITES) {
      assert.equal(isSiteAllowedForCulture(site, modern), true);
    }
  });

  it('filters sites by siteIds, countries, continents, and coastOnly', () => {
    const tibet: CultureConfig = {
      id: 'test-tibet',
      name: 'Tibet',
      allowedLocations: { siteIds: ['lhasa-valley'], label: 'Tibetan Plateau' },
    };
    assert.equal(hasLocationRestriction(tibet), true);
    assert.equal(formatLocationRestriction(tibet.allowedLocations), 'Tibetan Plateau');
    assert.deepEqual(filterSitesForCulture(EARTH_SITES, tibet).map(s => s.id), ['lhasa-valley']);
    assert.equal(isSiteAllowedForCulture(getSite('lhasa-valley'), tibet), true);
    assert.equal(isSiteAllowedForCulture(getSite('kyoto-basin'), tibet), false);

    const japan: CultureConfig = {
      id: 'test-japan',
      name: 'Japan',
      allowedLocations: { countries: ['Japan'] },
    };
    assert.equal(formatLocationRestriction(japan.allowedLocations), 'Japan');
    assert.deepEqual(filterSitesForCulture(EARTH_SITES, japan).map(s => s.id), ['kyoto-basin', 'shonan-coast']);

    const coastalOceania: CultureConfig = {
      id: 'test-poly',
      name: 'Polynesia',
      allowedLocations: { continents: ['Oceania'], siteIds: ['mahe-island'], coastOnly: true },
    };
    const polySites = filterSitesForCulture(EARTH_SITES, coastalOceania);
    assert.ok(polySites.length >= 3);
    assert.ok(polySites.every(s => s.coast));
    assert.equal(isSiteAllowedForCulture(getSite('barossa-valley'), coastalOceania), false);
    assert.equal(isSiteAllowedForCulture(getSite('northern-beaches'), coastalOceania), true);
    assert.equal(isSiteAllowedForCulture(getSite('mahe-island'), coastalOceania), true);

    const coastOnly: CultureConfig = {
      id: 'test-coast',
      name: 'Coast Only',
      allowedLocations: { coastOnly: true },
    };
    assert.equal(formatLocationRestriction(coastOnly.allowedLocations), 'Coastal sites');
    const coastSites = filterSitesForCulture(EARTH_SITES, coastOnly);
    assert.ok(coastSites.length > 0 && coastSites.length < EARTH_SITES.length);
    assert.ok(coastSites.every(s => s.coast));
  });

  it('validates allowedLocations in validateCultureConfig', () => {
    const base: CultureConfig = { id: 'test-era', name: 'Test Era' };
    assert.deepEqual(validateCultureConfig({ ...base, allowedLocations: { countries: ['Israel'], label: 'Israel' } }), []);
    assert.ok(validateCultureConfig({ ...base, allowedLocations: { siteIds: ['atlantis' as never] } }).length > 0);
    assert.ok(validateCultureConfig({ ...base, allowedLocations: { countries: ['Narnia'] } }).length > 0);
    assert.ok(validateCultureConfig({ ...base, allowedLocations: { continents: ['Pangaea'] } }).length > 0);
    // Country with no coastal sites + coastOnly -> matches no Earth sites
    assert.ok(validateCultureConfig({ ...base, allowedLocations: { countries: ['Egypt'], coastOnly: true } }).length > 0);
    // Scenario siteId outside allowedLocations
    const badScenario: CultureConfig = {
      ...base,
      allowedLocations: { countries: ['Japan'] },
      scenarios: [{
        id: 'sc1',
        title: 'Wrong place',
        yearLabel: '1603',
        siteId: 'nile-valley',
        description: 'desc',
        historicalContext: 'ctx',
        missionIds: [],
      }],
    };
    assert.ok(validateCultureConfig(badScenario).some(e => e.includes('not allowed by allowedLocations')));
  });

  it('validates every shipped DLC pack.json allowedLocations and enforces them in LocalCityHost.claimSite', () => {
    const dlcRoot = new URL('../../dlc/', import.meta.url);
    const dirs = readdirSync(dlcRoot).filter(d => d !== 'modern-extras' && existsSync(new URL(`${d}/pack.json`, dlcRoot))); // Not an era.
    assert.ok(dirs.length >= 16);
    for (const dir of dirs) {
      const pack = JSON.parse(readFileSync(new URL(`${dir}/pack.json`, dlcRoot), 'utf8'));
      const culture = pack.cultures[0] as CultureConfig;
      const locErrors = validateCultureConfig(culture).filter(e => e.includes('allowedLocations'));
      assert.deepEqual(locErrors, [], `${dir}: ${locErrors.join('; ')}`);
      if (hasLocationRestriction(culture)) {
        assert.ok(filterSitesForCulture(EARTH_SITES, culture).length > 0, `${dir} must allow at least one site`);
      }
    }

    const tibet = JSON.parse(readFileSync(new URL('tibetan-plateau/pack.json', dlcRoot), 'utf8')).cultures[0] as CultureConfig;
    const host = new LocalCityHost('w', 'owner', null, sink);
    const denied = host.claimSite('san-gregorio', 'Lhasa West', 'owner', 'Mayor', tibet);
    assert.equal(denied.success, false);
    assert.match(denied.error ?? '', /Tibetan Plateau/);

    const allowed = host.claimSite('lhasa-valley', 'Lhasa', 'owner', 'Mayor', tibet);
    assert.equal(allowed.success, true);
    host.stop();
  });
});
