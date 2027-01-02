import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BuildingType,
  createInitialHistoryProgress,
  hasCultureHistory,
  type CultureConfig,
} from '@cityzen/shared';
import { readCartFile } from '../src/cart/cartFile.ts';

const DLC_DIR = path.resolve(process.cwd(), 'dlc');
const ADDED_FACT_PACKS = new Set([
  'abyssal-reef', 'age-of-pyramids', 'art-deco-1920s', 'cyberpunk-2099',
  'edo-japan', 'medieval-europe', 'polynesian-island', 'viking-norse',
  'wild-west', 'ww2-times', 'roman-times',
  'before-the-kings', 'kingdom-of-israel', 'second-temple-days',
  'hasmonean-crossroads', 'islamic-golden-age', 'early-israel-1933-1950',
  'tibetan-plateau', 'ming-china', 'ancient-india', 'maya-aztec-inca', 'imperial-ethiopia',
]);
const VALID_BUILDINGS = new Set(Object.values(BuildingType));

describe('DLC Chronicle facts', () => {
  it('gives every official era readable, unlockable facts with valid building links', () => {
    const folders = fs.readdirSync(DLC_DIR).filter(name =>
      name !== 'modern-extras' && fs.existsSync(path.join(DLC_DIR, name, 'pack.json')), // Not an era.
    );
    for (const folder of folders) {
      const culture = JSON.parse(fs.readFileSync(path.join(DLC_DIR, folder, 'pack.json'), 'utf8'))
        .cultures[0] as CultureConfig;
      assert.ok(hasCultureHistory(culture), `${folder} has no Chronicle content`);
      assert.ok((culture.facts?.length ?? 0) >= 7, `${folder} needs a substantial fact collection`);
      const ids = culture.facts!.map(fact => fact.id);
      assert.equal(new Set(ids).size, ids.length, `${folder} repeats a fact ID`);
      for (const fact of culture.facts!) {
        assert.ok(fact.title && fact.summary && fact.body, `${folder}: ${fact.id} is incomplete`);
        assert.ok(fact.unlockOnStart || fact.relatedBuildings?.length || fact.relatedMissionIds?.length,
          `${folder}: ${fact.id} cannot be unlocked`);
        for (const building of fact.relatedBuildings ?? []) {
          assert.ok(VALID_BUILDINGS.has(building), `${folder}: ${fact.id} has invalid building ${building}`);
        }
        if (fact.sourceUrl) {
          assert.equal(new URL(fact.sourceUrl!).protocol, 'https:', `${folder}: ${fact.id} needs an HTTPS source`);
        }
      }
      assert.ok(createInitialHistoryProgress(culture).unlockedFactIds.length > 0,
        `${folder} has no fact available on start`);
    }
  });

  it('includes the new facts in every updated DLC cart', async () => {
    for (const folder of ADDED_FACT_PACKS) {
      const pack = JSON.parse(fs.readFileSync(path.join(DLC_DIR, folder, 'pack.json'), 'utf8'));
      const culture = pack.cultures[0] as CultureConfig;
      const cartPath = path.join(DLC_DIR, folder, `cityzen-culture-${culture.id}.cart.png`);
      const packedBytes = await readCartFile(fs.readFileSync(cartPath), 'pack.json', 1 << 20);
      assert.ok(packedBytes, `${folder}: packed cart is missing pack.json`);
      const packed = JSON.parse(new TextDecoder().decode(packedBytes)).cultures[0] as CultureConfig;
      assert.deepEqual(packed.facts, culture.facts, `${folder}: cart facts are out of date`);
    }
  });
});
