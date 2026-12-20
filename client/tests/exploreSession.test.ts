import test from 'node:test';
import assert from 'node:assert/strict';
import { ExploreSessionStore, type ExploreSession } from '../src/world/explore/ExploreSession.ts';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
const session: ExploreSession = {
  cityId: 'home', kind: 'fly', x: 89.127, z: -12.304, yaw: -1.3,
  y: 7.4, view: 1, helicopter: 'scout',
};

test('reload retains every explore mode, fractional region position, facing and camera', () => {
  const disk = storage();
  for (const kind of ['walk', 'drive', 'boat', 'fly', 'ride', 'train'] as const) {
    const saved = { ...session, kind };
    new ExploreSessionStore('world-a', disk).save(saved);
    assert.deepEqual(new ExploreSessionStore('world-a', disk).load(), saved);
    assert.equal(new ExploreSessionStore('world-b', disk).load(), null);
  }
});

test('leaving explore clears the saved trip', () => {
  const disk = storage(), store = new ExploreSessionStore('world', disk);
  store.save(session);
  store.save(null);
  assert.equal(new ExploreSessionStore('world', disk).load(), null);
});

test('invalid or corrupt saves do not prevent loading the game', () => {
  const disk = storage(), store = new ExploreSessionStore('world', disk);
  for (const value of ['{', 'null', '[]', ...[
    { kind: 'teleport' }, { x: '12' }, { z: null }, { yaw: null }, { view: -1 },
    { view: 0.5 }, { cityId: '' }, { helicopter: 'missing' }, { y: 'high' },
  ].map(patch => JSON.stringify({ ...session, ...patch }))]) {
    disk.setItem('world', value);
    assert.equal(store.load(), null, value);
  }
});

test('unavailable storage does not interrupt play', () => {
  const fail = () => { throw new Error('Storage unavailable'); };
  const store = new ExploreSessionStore('world', { getItem: fail, setItem: fail, removeItem: fail });
  assert.equal(store.load(), null);
  assert.doesNotThrow(() => store.save(session));
  assert.doesNotThrow(() => store.save(null));
});
