import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerWallet, STARTING_CASH, formatCash } from '../src/world/explore/PlayerWallet.ts';

// The store's model imports its wallet the way the bundler resolves it, with `.js`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { ClothingStoreModel, TURN_STEP } = await import('../src/ui/ClothingStoreModel.ts');

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function store() {
  const wallet = new PlayerWallet('w', storage());
  const model = new ClothingStoreModel(wallet);
  model.reset();
  return { wallet, model };
}

test('the clothing store opens on the outfit being worn, facing front', () => {
  const { wallet, model } = store();
  assert.equal(model.selected.id, 'outfit-original');
  wallet.buy('outfit-track');
  model.turn(1);
  model.reset();
  assert.equal(model.selected.id, 'outfit-track');
  assert.equal(model.rotation, 0);
});

test('the list is names with a price, Owned or Wearing pill', () => {
  const { wallet, model } = store();
  wallet.buy('outfit-bomber');
  wallet.buy('outfit-track');
  const rows = Object.fromEntries(model.rows().map(row => [row.id, row.pill]));
  assert.equal(rows['outfit-original'], 'Owned');
  assert.equal(rows['outfit-bomber'], 'Owned');
  assert.equal(rows['outfit-track'], 'Wearing');
  assert.equal(rows['outfit-summer'], formatCash(220));
  assert.equal(model.rows().length, 8);
  assert.deepEqual(model.rows().find(row => row.id === 'outfit-summer')!.swatch, { jacket: 0xc9b48d, shirt: 0x8fc0e0, trousers: 0xd9cfb8 });
});

test('clicking an outfit tries it on the preview without buying or wearing it', () => {
  const { wallet, model } = store();
  const cash = wallet.cash;
  assert.equal(model.select('outfit-summer'), true);
  assert.equal(model.selected.id, 'outfit-summer');
  assert.equal(wallet.cash, cash);
  assert.equal(wallet.owns('outfit-summer'), false);
  assert.equal(wallet.using('outfit-original'), true);
  assert.deepEqual(model.previewLook().outfit, { jacket: 0xc9b48d, shirt: 0x8fc0e0, trousers: 0xd9cfb8 });
  assert.equal(model.previewLook().gun, null);
  // The original outfit shows the character as it came.
  model.select('outfit-original');
  assert.equal(model.previewLook().outfit, null);
  // Other shops' items are not outfits.
  assert.equal(model.select('car-civic'), false);
  assert.equal(model.selected.id, 'outfit-original');
});

test('the preview keeps its turn while outfits are tried on', () => {
  const { model } = store();
  model.drag(120);
  const turned = model.rotation;
  assert.ok(turned > 0);
  model.select('outfit-leather');
  model.select('outfit-white');
  assert.equal(model.rotation, turned);
});

test('the preview turns freely all the way round, both ways', () => {
  const { model } = store();
  const full = Math.PI * 2;
  for (let i = 0; i < 40; i++) model.turn(TURN_STEP);
  assert.ok(model.rotation >= 0 && model.rotation < full);
  assert.ok(Math.abs(model.rotation - ((40 * TURN_STEP) % full)) < 1e-9);
  model.reset();
  model.turn(-0.5);
  assert.ok(Math.abs(model.rotation - (full - 0.5)) < 1e-9);
  model.wheel(50);
  assert.ok(model.rotation > full - 0.5);
  model.turn(Number.NaN);
  assert.ok(Number.isFinite(model.rotation));
});

test('arrow keys walk the selection through the list and stop at its ends', () => {
  const { model } = store();
  assert.equal(model.step(-1), 'outfit-original');
  assert.equal(model.step(1), 'outfit-navy');
  for (let i = 0; i < 20; i++) model.step(1);
  assert.equal(model.selected.id, 'outfit-white');
});

test('the action button buys, wears, or says why it cannot', () => {
  const { wallet, model } = store();
  assert.deepEqual(model.action(), { label: 'Wearing', disabled: true, reason: 'You are wearing this' });

  model.select('outfit-summer');
  assert.equal(model.action().label, `Buy — ${formatCash(220)}`);
  assert.equal(model.action().disabled, false);
  assert.equal(model.status(), formatCash(220));
  const bought = model.confirm();
  assert.deepEqual(bought, { ok: true, message: `Wearing Summer linen · ${formatCash(220)} paid` });
  assert.equal(wallet.cash, STARTING_CASH - 220);
  assert.equal(wallet.using('outfit-summer'), true);
  assert.equal(model.action().disabled, true);
  assert.equal(model.status(), 'Wearing');

  model.select('outfit-original');
  assert.equal(model.action().label, 'Wear');
  assert.equal(model.action().disabled, false);
  assert.equal(model.status(), 'Owned');
  assert.deepEqual(model.confirm(), { ok: true, message: 'Wearing Tweed and denim' });
  assert.equal(wallet.cash, STARTING_CASH - 220);

  model.select('outfit-white');
  wallet.bill(wallet.cash - 100);
  const action = model.action();
  assert.equal(action.disabled, true);
  assert.equal(action.label, `${formatCash(1500)} short`);
  assert.equal(model.confirm().ok, false);
  assert.equal(wallet.owns('outfit-white'), false);
});
