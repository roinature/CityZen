import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CULTURE_ID, EARTH_SITES, type CultureConfig } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { eraFilterOptions, eraOptions } = await import('../src/ui/eraOptions.ts');

const MODERN: CultureConfig = { id: DEFAULT_CULTURE_ID, name: 'Modern (Default)', baseStyle: 'classic' };
const ETHIOPIA: CultureConfig = {
  id: 'dev:imperial-ethiopia', name: 'Imperial Ethiopia (1889)', eraLabel: 'Ethiopian Empire', startYear: 1889,
  description: 'Menelik II.', baseStyle: 'classic', allowedLocations: { countries: ['Ethiopia'], label: 'Ethiopia' },
};
const HASMONEAN: CultureConfig = {
  id: 'hasmonean-crossroads', name: 'Hasmonean Crossroads', eraLabel: 'Before Roman Rule', startYear: -140, baseStyle: 'classic',
};
const ALL = [MODERN, ETHIOPIA, HASMONEAN];

describe('era picker options', () => {
  it('puts eras the site cannot host last, with the reason', () => {
    const site = EARTH_SITES.find(s => s.country !== 'Ethiopia')!;
    const options = eraOptions(ALL, site);
    assert.deepEqual(options.map(o => o.id), [MODERN.id, HASMONEAN.id, ETHIOPIA.id]);
    assert.equal(options[2].note, 'Ethiopia only');
  });

  it('locks nothing where the era belongs, or before a site is chosen', () => {
    const site = EARTH_SITES.find(s => s.country === 'Ethiopia')!;
    for (const options of [eraOptions(ALL, site), eraOptions(ALL)]) {
      assert.ok(options.every(o => !o.locked && !o.note));
    }
  });

  it('gives each era its picture, year and a name that does not repeat the year', () => {
    const [modern, ethiopia, hasmonean] = eraOptions(ALL);
    assert.equal(modern.art?.previewImage, 'dlc-previews/modern.jpg');
    assert.equal(ethiopia.name, 'Imperial Ethiopia');
    assert.equal(ethiopia.era, '1889 · Ethiopian Empire');
    assert.equal(ethiopia.art?.previewImage, 'dlc-previews/imperial-ethiopia.jpg');
    assert.equal(hasmonean.era, '140 BC · Before Roman Rule');
    assert.equal(hasmonean.art?.previewImage, 'dlc-previews/hasmonean-crossroads.jpg');
  });

  it('offers the map filter every era, noting where each is limited to', () => {
    const options = eraFilterOptions(ALL, '');
    assert.deepEqual(options.map(o => o.id), ['', ...ALL.map(c => c.id)]);
    assert.deepEqual(options.map(o => o.note), [undefined, undefined, 'Ethiopia only', undefined]);
    assert.ok(options.every(o => !o.locked));
  });
});
