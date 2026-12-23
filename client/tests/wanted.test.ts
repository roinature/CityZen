import assert from 'node:assert/strict';
import test from 'node:test';
import { FINE_PER_STAR, MAX_STARS, Wanted } from '../src/world/explore/Wanted.ts';
import { PlayerWallet, STARTING_CASH } from '../src/world/explore/PlayerWallet.ts';

/** Runs `seconds` in tenths; returns the stars an arrest came with (0 if none) and the calls made. */
function run(wanted: Wanted, seconds: number, police = Infinity, speed = 0) {
  let busted = 0, calls = 0;
  for (let i = 0; i < seconds * 10; i++) {
    const tick = wanted.update(0.1, police, speed);
    busted ||= tick.busted;
    if (tick.call) calls++;
  }
  return { busted, calls };
}

test('nobody is wanted until someone is shot, and each victim adds a star up to five', () => {
  const wanted = new Wanted();
  assert.deepEqual(run(wanted, 30, 0.1), { busted: 0, calls: 0 });
  for (let i = 0; i < 8; i++) wanted.crime();
  assert.equal(wanted.stars, MAX_STARS);
});

test('the police are called at once, and again while the search goes on', () => {
  const wanted = new Wanted();
  wanted.crime();
  assert.equal(wanted.update(0.1, Infinity, 0).call, true);
  assert.equal(wanted.update(0.1, Infinity, 0).call, false);
  assert.equal(run(wanted, 20, 3).calls, 2);
});

test('stars fade one at a time out of sight, and not while a police car can see', () => {
  const wanted = new Wanted();
  wanted.crime();
  wanted.crime();
  run(wanted, 60, 3);
  assert.equal(wanted.stars, 2);
  run(wanted, 12);
  assert.equal(wanted.stars, 2);
  assert.equal(wanted.cooling, true);
  run(wanted, 5);
  assert.equal(wanted.stars, 1);
  run(wanted, 16);
  assert.equal(wanted.stars, 0);
  assert.equal(wanted.cooling, false);
});

test('a police car alongside makes the arrest, unless the wanted keeps moving', () => {
  const wanted = new Wanted();
  wanted.crime();
  wanted.crime();
  wanted.crime();
  assert.equal(run(wanted, 5, 0.4, 0.55).busted, 0);
  assert.equal(run(wanted, 1.5, 0.4).busted, 0);
  assert.equal(run(wanted, 1, 0.4).busted, 3);
  assert.equal(wanted.stars, 0);
});

test('an arrest costs the fine and the gun in hand', () => {
  const values = new Map<string, string>();
  const wallet = new PlayerWallet('w', { getItem: k => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); } });
  wallet.buy('gun-pistol');
  const cash = wallet.cash;
  const result = wallet.arrest(3 * FINE_PER_STAR);
  assert.equal(result.paid, 900);
  assert.equal(result.gun?.id, 'gun-pistol');
  assert.equal(wallet.cash, cash - 900);
  assert.equal(wallet.owns('gun-pistol'), false);
  assert.equal(wallet.getLook().gun, null);
  // Never more than there is.
  assert.equal(wallet.arrest(STARTING_CASH * 10).paid, cash - 900);
  assert.equal(wallet.cash, 0);
});
