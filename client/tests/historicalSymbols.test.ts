import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRestrictedHistoricalSymbolRegion,
  resolveHistoricalSymbolAssets,
  resolveHistoricalSymbolMode,
  shouldSubstituteHistoricalSymbols,
} from '../src/world/historicalSymbols.ts';
import {
  GERMANY_PROLOGUE_BOYCOTT_EVENT_ID,
  GERMANY_PROLOGUE_KRISTALLNACHT_EVENT_ID,
  GERMANY_PROLOGUE_SCENARIO_ID,
  resolveProloguePhase,
} from '../src/world/historicalSymbols.ts';
import type { CityState } from '@cityzen/shared';

test('historicalSymbols auto substitutes for de-DE, de-AT, plain de, and Berlin/Vienna timezones', () => {
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['de-DE'], timeZone: 'UTC' }), true);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['de-AT'], timeZone: 'UTC' }), true);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['de'], timeZone: 'UTC' }), true);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['en-US'], timeZone: 'Europe/Berlin' }), true);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['en-GB'], timeZone: 'Europe/Vienna' }), true);

  assert.equal(resolveHistoricalSymbolMode('auto', { languages: ['de-DE'], timeZone: 'Europe/Berlin' }), 'substitute');
  assert.equal(resolveHistoricalSymbolMode('auto', { languages: ['de-AT'], timeZone: 'Europe/Vienna' }), 'substitute');

  const deAssets = resolveHistoricalSymbolAssets('auto', { languages: ['de-DE'], timeZone: 'Europe/Berlin' });
  assert.equal(deAssets.mode, 'substitute');
  assert.equal(deAssets.emblemKind, 'neutral_disc');
  assert.equal(deAssets.armbandEmblem, 'neutral_disc');
  assert.equal(deAssets.showStarOfDavid, false);
  assert.equal(deAssets.windowDaubText, 'GESPERRT');
  assert.ok(!deAssets.boycottPlacardLines.join(' ').includes('JUDEN'));
});

test('historicalSymbols auto shows real historical symbols outside Germany and Austria', () => {
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['en-US'], timeZone: 'America/New_York' }), false);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['he-IL'], timeZone: 'Asia/Jerusalem' }), false);
  assert.equal(isRestrictedHistoricalSymbolRegion({ languages: ['de-CH', 'de'], timeZone: 'Europe/Zurich' }), false);

  const usAssets = resolveHistoricalSymbolAssets('auto', { languages: ['en-US'], timeZone: 'America/New_York' });
  assert.equal(usAssets.mode, 'historical');
  assert.equal(usAssets.emblemKind, 'swastika');
  assert.equal(usAssets.armbandEmblem, 'swastika');
  assert.equal(usAssets.showStarOfDavid, true);
  assert.equal(usAssets.windowDaubText, 'JUDE');
  assert.ok(usAssets.boycottPlacardLines.join(' ').includes('KAUFT NICHT BEI JUDEN'));
});

test('historicalSymbols show and substitute explicitly override region detection', () => {
  assert.equal(shouldSubstituteHistoricalSymbols('show', { languages: ['de-DE'], timeZone: 'Europe/Berlin' }), false);
  assert.equal(resolveHistoricalSymbolAssets('show', { languages: ['de-DE'], timeZone: 'Europe/Berlin' }).emblemKind, 'swastika');

  assert.equal(shouldSubstituteHistoricalSymbols('substitute', { languages: ['en-US'], timeZone: 'America/New_York' }), true);
  assert.equal(resolveHistoricalSymbolAssets('substitute', { languages: ['en-US'], timeZone: 'America/New_York' }).emblemKind, 'neutral_disc');
});

test('resolveProloguePhase activates only for prologue scenario and tracks event progression', () => {
  const makeCity = (scenarioId?: string, triggeredEventIds: string[] = [], gameYear = 1): CityState => ({
    clock: { gameYear },
    historyProgress: scenarioId
      ? { scenarioId, completedMissionIds: [], unlockedFactIds: [], triggeredEventIds }
      : undefined,
  } as unknown as CityState);

  assert.deepEqual(resolveProloguePhase(makeCity('early-israel-1933-1950-scenario-1')), {
    active: false, boycott: false, kristallnacht: false,
  });
  assert.deepEqual(resolveProloguePhase(makeCity(GERMANY_PROLOGUE_SCENARIO_ID, [], 1)), {
    active: true, boycott: false, kristallnacht: false,
  });
  assert.deepEqual(resolveProloguePhase(makeCity(GERMANY_PROLOGUE_SCENARIO_ID, [GERMANY_PROLOGUE_BOYCOTT_EVENT_ID], 1)), {
    active: true, boycott: true, kristallnacht: false,
  });
  assert.deepEqual(resolveProloguePhase(makeCity(GERMANY_PROLOGUE_SCENARIO_ID, [GERMANY_PROLOGUE_BOYCOTT_EVENT_ID, GERMANY_PROLOGUE_KRISTALLNACHT_EVENT_ID], 5)), {
    active: true, boycott: true, kristallnacht: true,
  });
});
