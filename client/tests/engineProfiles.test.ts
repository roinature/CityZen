import test from 'node:test';
import assert from 'node:assert/strict';
const { ENGINE_PROFILES, resolveEngineProfile } = await import('../src/audio/engineProfiles.ts');

const MOTORIZED_MODELS = [
  'civic',
  'fiesta',
  'mini',
  'kansai',
  'cheetah',
  'kawasaki',
  'ridgeback',
  'longhaul',
  'pickup',
  'police',
  'taxi',
  'fire',
  'daf',
  'tractor',
  'ambulance',
  'garbage',
  'boat',
  'default',
] as const;

test('every motorized vehicle resolves to its own dedicated engine profile', () => {
  const signatures = new Set<string>();
  for (const model of MOTORIZED_MODELS) {
    const resolved = resolveEngineProfile(model);
    assert.equal(resolved.id, model, `expected dedicated profile for ${model}`);
    const p = resolved.profile;
    assert.ok(p.pitchScale > 0.3 && p.pitchScale < 2.0, `${model} pitchScale in audible range`);
    assert.ok(p.redlineRpm > p.idleRpm, `${model} redline > idle`);
    assert.ok(p.gain > 0 && p.gain <= 1.5, `${model} gain in safe range`);
    assert.ok(p.pulseDepth >= 0 && p.pulseDepth <= 0.5, `${model} pulseDepth in safe range`);
    assert.ok(p.turboLevel >= 0 && p.turboLevel <= 0.3, `${model} turboLevel in safe range`);

    // Every vehicle should have a unique acoustic signature.
    const sig = [
      p.pitchScale,
      p.exhaustFreq,
      p.firingHzPer1k,
      p.drive,
      p.pulseDepth,
      p.turboLevel,
    ].join(':');
    assert.ok(!signatures.has(sig), `duplicate sound signature for ${model}`);
    signatures.add(sig);
  }
});

test('unknown or missing models fall back cleanly to default', () => {
  assert.equal(resolveEngineProfile(undefined).id, 'default');
  assert.equal(resolveEngineProfile('unknown-car').id, 'default');
  assert.equal(resolveEngineProfile('unknown-car').profile, ENGINE_PROFILES.default);
});

test('distinct vehicle classes sit in expected tonal registers', () => {
  // Heavy diesels sit well below everyday cars, while sportbikes & supercars sit well above.
  assert.ok(ENGINE_PROFILES.daf.pitchScale < ENGINE_PROFILES.civic.pitchScale);
  assert.ok(ENGINE_PROFILES.fire.pitchScale < ENGINE_PROFILES.civic.pitchScale);
  assert.ok(ENGINE_PROFILES.tractor.pitchScale < ENGINE_PROFILES.civic.pitchScale);
  assert.ok(ENGINE_PROFILES.cheetah.pitchScale > ENGINE_PROFILES.civic.pitchScale);
  assert.ok(ENGINE_PROFILES.kawasaki.pitchScale > ENGINE_PROFILES.cheetah.pitchScale);

  // V-twin cruiser and farm tractor have pronounced rhythmic cylinder pulse.
  assert.ok(ENGINE_PROFILES.ridgeback.pulseDepth >= 0.35);
  assert.ok(ENGINE_PROFILES.tractor.pulseDepth >= 0.35);

  // Turbocharged vehicles have audible turbo spool; naturally aspirated Civic does not.
  assert.ok(ENGINE_PROFILES.kansai.turboLevel > 0.1);
  assert.ok(ENGINE_PROFILES.daf.turboLevel > 0.1);
  assert.equal(ENGINE_PROFILES.civic.turboLevel, 0);
});
