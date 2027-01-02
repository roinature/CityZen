import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && specifier.endsWith('.js')) return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
      throw error;
    }
  },
});
const { demandCircle, demandPercent } = await import('../src/ui/demandPie.ts');

test('each zone fills its own third of the circle as far as it is wanted', () => {
  const { background, text } = demandCircle({ residential: 1, commercial: 0.5, industrial: -0.4 });
  assert.match(background, /#66BB6A 0\.0% 33\.3%/);
  assert.match(background, /#42A5F5 33\.3% 50\.0%/);
  assert.match(background, /#FFA726 66\.7% 66\.7%/, 'a zone nobody wants fills nothing');
  assert.equal(text, 'residential +100%, commercial +50%, industrial -40%');
});

test('demand out of range or missing is not drawn past its third', () => {
  assert.equal(demandPercent(3), '+100%');
  assert.equal(demandPercent(NaN), '0%');
  assert.match(demandCircle({ residential: 3, commercial: NaN, industrial: 0 }).background, /#66BB6A 0\.0% 33\.3%/);
});
