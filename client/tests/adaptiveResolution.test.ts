import test from 'node:test';
import assert from 'node:assert/strict';
const { AdaptiveResolution } = await import('../src/scene/AdaptiveResolution.ts');

/** Runs a game whose frame time depends on the scale it is drawn at; returns every change of scale. */
function play(pixelRatio: number) {
  const adaptive = new AdaptiveResolution(pixelRatio);
  let now = 0, scale = adaptive.frame(now);
  const changes: Array<{ at: number; scale: number }> = [];
  const run = (seconds: number, frameTime: (scale: number) => number) => {
    const end = now + seconds;
    changes.length = 0;
    while (now < end) {
      now += frameTime(scale);
      const next = adaptive.frame(now);
      if (next !== scale) changes.push({ at: now, scale: next });
      scale = next;
    }
    return changes.map(change => change.scale);
  };
  return { run, scale: () => scale, changes };
}

/** A frame that takes `fixed` seconds and `full` more for a full screen of pixels, no faster than 60 a second. */
const gpu = (fixed: number, full: number) => (scale: number) => Math.max(1 / 60, fixed + full * scale * scale);

test('a smooth game stays at full resolution, hitches and loading included', () => {
  const game = play(2);
  assert.deepEqual(game.run(4, () => 0.2), [], 'models are still loading');
  assert.deepEqual(game.run(60, () => 1 / 60), []);
  let frame = 0;
  assert.deepEqual(game.run(60, () => ++frame % 30 === 0 ? 0.15 : 1 / 60), []);
});

test('it lowers the resolution only as far as it takes', () => {
  const game = play(2);
  game.run(40, gpu(0.005, 0.03));
  // At 70% a frame still takes a little longer than the screen's.
  assert.equal(game.scale(), 0.6);
});

test('a game that misses one frame in four is slow, though it averages close to 50 a second', () => {
  const game = play(2);
  let frame = 0;
  game.run(40, scale => scale > 0.7 && ++frame % 4 === 0 ? 1 / 30 : 1 / 60);
  assert.equal(game.scale(), 0.7);
});

test('the sharp picture comes back when lowering the resolution does not help', () => {
  const game = play(2);
  assert.deepEqual(game.run(40, () => 0.05), [0.85, 0.7, 0.6, 0.5, 1]);
  assert.deepEqual(game.run(25, () => 0.05), [], 'and it does not try again at once');
});

test('a low resolution that helps is kept, even if the game is still slow', () => {
  const game = play(2);
  game.run(120, gpu(0.025, 0.03));
  assert.equal(game.scale(), 0.5);
});

test('a town that grows heavier keeps the low resolution, after one look at the full one', () => {
  const game = play(2);
  game.run(14, gpu(0.005, 0.03));
  // Now slower at half resolution than it first was at full, but far slower still at full.
  const steps = game.run(55, gpu(0.03, 0.03));
  assert.equal(game.scale(), 0.5);
  assert.ok(steps.filter(scale => scale === 1).length <= 1, steps.join());
});

test('the resolution rises again once there is room', () => {
  const game = play(2);
  game.run(30, gpu(0.005, 0.06));
  assert.ok(game.scale() < 0.7);
  game.run(60, () => 1 / 60);
  assert.equal(game.scale(), 1);
});

test('a step up that proves too slow is undone, and tried ever less often', () => {
  const game = play(2);
  // Keeps up with the screen at 70%, and falls well short at 85%.
  const load = (scale: number) => scale > 0.7 ? 1 / 30 : 1 / 60;
  game.run(20, load);
  const steps = game.run(200, load);
  assert.equal(game.scale(), 0.7);
  assert.ok(steps.length >= 4 && steps.length <= 12, `${steps.length} changes in 200 seconds`);
  const tries = game.changes.filter(change => change.scale === 0.85).map(change => change.at);
  const waits = tries.slice(1).map((at, i) => at - tries[i]);
  for (let i = 1; i < waits.length; i++) assert.ok(waits[i] > waits[i - 1] * 1.4);
});

test('an ordinary screen is not lowered as far as a sharp one', () => {
  for (const [pixelRatio, lowest] of [[1, 0.7], [1.5, 0.7], [2, 0.5], [3, 0.5]]) {
    const game = play(pixelRatio);
    game.run(60, gpu(0.02, 0.1));
    assert.equal(game.scale(), lowest, `pixel ratio ${pixelRatio}`);
  }
});

test('coming back to a hidden tab is not a slow frame', () => {
  const game = play(2);
  game.run(10, () => 1 / 60);
  let frame = 0;
  assert.deepEqual(game.run(100, () => ++frame % 40 === 0 ? 5 : 1 / 60), []);
});
