import test from 'node:test';
import assert from 'node:assert/strict';
import { randomTownName, suggestTownName } from '../src/ui/townNames.ts';

test('a town lends its name with a direction only once', () => {
  assert.equal(suggestTownName('Ashford', 'east', ['Ashford']), 'Ashford East');
  assert.doesNotMatch(suggestTownName('Ashford', 'north', ['Ashford', 'ashford east']), /Ashford/);
});

test('directions never stack up', () => {
  for (const direction of ['north', 'east', 'south', 'west'] as const) {
    assert.doesNotMatch(suggestTownName('Ashford East', direction, ['Ashford', 'Ashford East']), /Ashford|\s(North|East|South|West)$/);
  }
});

test('a name too long for a direction is not cut short', () => {
  assert.doesNotMatch(suggestTownName('A'.repeat(38), 'east', []), /AAA/);
});

test('random names do not repeat one already in the world', () => {
  const taken: string[] = [];
  for (let i = 0; i < 500; i++) {
    const name = randomTownName(taken.map(n => n.toUpperCase()));
    assert.ok(name.length <= 40);
    assert.ok(!taken.includes(name), `${name} came up twice`);
    taken.push(name);
  }
});

test('a name still comes back once every one is used', () => {
  const taken: string[] = [];
  for (let i = 0; i < 2000; i++) taken.push(randomTownName(taken));
  assert.ok(randomTownName(taken));
});
