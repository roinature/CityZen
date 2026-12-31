import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerWallet, STARTING_CASH, formatCash } from '../src/world/explore/PlayerWallet.ts';

// The shop preview's model imports its wallet the way the bundler resolves it, with `.js`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { ShopPreviewModel, TURN_STEP } = await import('../src/ui/ShopPreviewModel.ts');

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function store() {
  const wallet = new PlayerWallet('w', storage());
  const model = new ShopPreviewModel(wallet);
  model.reset('clothes');
  return { wallet, model };
}

test('the clothing store opens on the outfit being worn, facing front', () => {
  const { wallet, model } = store();
  assert.equal(model.selected.id, 'outfit-original');
  wallet.buy('outfit-track');
  model.turn(1);
  model.reset('clothes');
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
  assert.equal(model.rows().length, 17);
  assert.equal(rows['outfit-scuba'], formatCash(650));
  assert.deepEqual(model.rows().find(row => row.id === 'outfit-summer')!.swatch, [0xc9b48d, 0x8fc0e0, 0xd9cfb8]);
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
  model.reset('clothes');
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
  assert.equal(model.step(1), 'outfit-tweed');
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
  assert.deepEqual(model.confirm(), { ok: true, message: 'Wearing Olive tee and jeans' });
  assert.equal(wallet.cash, STARTING_CASH - 220);

  model.select('outfit-white');
  wallet.bill(wallet.cash - 100);
  const action = model.action();
  assert.equal(action.disabled, true);
  assert.equal(action.label, `${formatCash(1500)} short`);
  assert.equal(model.confirm().ok, false);
  assert.equal(wallet.owns('outfit-white'), false);
});

function shop(kind: 'clothes' | 'barber' | 'laundry' | 'tattoo' | 'cars' | 'guns') {
  const wallet = new PlayerWallet('w', storage());
  const model = new ShopPreviewModel(wallet);
  model.reset(kind);
  return { wallet, model };
}

test('every shop opens on what you have now, or its first item', () => {
  const { wallet, model } = shop('barber');
  assert.equal(model.selected.id, 'hair-trim');
  assert.equal(model.subject, 'character');
  wallet.buy('hair-red');
  model.reset('barber');
  assert.equal(model.selected.id, 'hair-red');

  model.reset('guns');
  assert.equal(model.selected.id, 'gun-bat');
  assert.equal(model.subject, 'gun');
  wallet.buy('gun-smg');
  model.reset('guns');
  assert.equal(model.selected.id, 'gun-smg');

  model.reset('cars');
  assert.equal(model.selected.id, 'car-civic');
  assert.equal(model.subject, 'vehicle');

  model.reset('tattoo');
  assert.equal(model.selected.id, 'tattoo-anchor');
  wallet.buy('tattoo-rose');
  model.reset('tattoo');
  assert.equal(model.selected.id, 'tattoo-rose');

  model.reset('laundry');
  assert.equal(model.selected.id, 'wash');
  assert.equal(model.subject, 'character');
});

test('picking an item in any shop only previews it', () => {
  for (const [kind, id] of [['barber', 'hair-blue'], ['guns', 'gun-rifle'], ['cars', 'car-fiesta'], ['tattoo', 'tattoo-star']] as const) {
    const { wallet, model } = shop(kind);
    const before = JSON.stringify(wallet.getLook()) + wallet.cash + JSON.stringify(wallet.car());
    assert.equal(model.select(id), true);
    assert.equal(model.selected.id, id);
    assert.equal(JSON.stringify(wallet.getLook()) + wallet.cash + JSON.stringify(wallet.car()), before, kind);
    // Items of other shops are refused.
    assert.equal(model.select('outfit-navy'), kind === 'clothes');
  }
});

test('the preview shows the selected cut, tattoo or wash on the player as they are', () => {
  const { wallet, model } = shop('clothes');
  wallet.buy('outfit-navy');
  wallet.buy('tattoo-anchor');

  model.reset('barber');
  model.select('hair-blue');
  assert.deepEqual(model.previewLook().hair, { shade: 0x2f6fe0 });
  assert.deepEqual(model.previewLook().outfit, wallet.getLook().outfit);
  assert.deepEqual(model.previewLook().tattoos, ['anchor']);
  assert.equal(model.focus(), 'head');

  model.reset('tattoo');
  model.select('tattoo-rose');
  assert.deepEqual(model.previewLook().tattoos, ['anchor', 'rose']);
  assert.equal(model.focus(), 'bust');
  model.select('tattoo-tear');
  assert.equal(model.focus(), 'head');
  model.select('tattoo-bands');
  assert.equal(model.focus(), 'hands');

  wallet.wear(300);
  assert.ok(wallet.cleanliness < 1);
  model.reset('laundry');
  assert.equal(model.previewLook().clean, 1);
  assert.deepEqual(model.previewLook().outfit, wallet.getLook().outfit);
  assert.match(model.note(), /now: /);

  wallet.buy('gun-pistol');
  model.reset('clothes');
  assert.equal(model.previewLook().gun, null);
  assert.equal(model.focus(), 'full');
});

test('the action buttons keep each shop\'s words and rules', () => {
  const { wallet, model } = shop('barber');
  assert.equal(model.action().label, 'Current');
  assert.equal(model.action().disabled, true);
  model.select('hair-blond');
  assert.equal(model.action().label, 'Cut');
  assert.deepEqual(model.confirm(), { ok: true, message: `Blond done · ${formatCash(85)} paid` });
  assert.equal(wallet.cash, STARTING_CASH - 85);
  assert.equal(model.action().label, 'Current');

  model.reset('guns');
  model.select('gun-pistol');
  assert.equal(model.action().label, 'Buy');
  assert.deepEqual(model.confirm(), { ok: true, message: `Carrying the 9 mm pistol · ${formatCash(450)} paid` });
  assert.equal(model.action().label, 'Put away');
  assert.equal(model.action().disabled, false);
  assert.deepEqual(model.confirm(), { ok: true, message: '9 mm pistol put away' });
  assert.equal(model.action().label, 'Carry');
  model.select('gun-rifle');
  assert.equal(model.rows().find(row => row.id === 'gun-pistol')!.pill, 'Owned');

  model.reset('tattoo');
  model.select('tattoo-star');
  assert.equal(model.action().label, 'Get inked');
  assert.deepEqual(model.confirm(), { ok: true, message: `Nautical star tattoo done · ${formatCash(180)} paid` });
  assert.equal(model.action().label, 'Inked');
  assert.equal(model.action().disabled, true);
  assert.equal(model.rows().find(row => row.id === 'tattoo-star')!.pill, 'Inked');

  model.reset('cars');
  assert.equal(model.action().label, 'In use');
  model.select('car-civic');
  model.select('car-mini');
  assert.equal(model.action().label, `${formatCash(14000 - wallet.cash)} short`);
  assert.equal(model.action().disabled, true);
  wallet.earn(10000);
  model.select('car-fiesta');
  assert.equal(model.action().label, 'Buy');
  assert.equal(model.confirm().ok, true);
  assert.equal(wallet.car().model, 'fiesta');
  assert.equal(model.action().label, 'In use');
  model.select('car-civic');
  assert.equal(model.action().label, 'Use');

  model.reset('laundry');
  assert.equal(model.action().label, 'Clean');
  assert.equal(model.action().disabled, true);
  wallet.wear(300);
  assert.equal(model.action().label, 'Wash');
  assert.deepEqual(model.confirm(), { ok: true, message: `Fresh and clean · ${formatCash(12)} paid` });
  assert.equal(wallet.cleanliness, 1);
});

test('the turn is kept while picking items in any shop, and resets when a shop opens', () => {
  const { model } = shop('guns');
  model.drag(90);
  const turned = model.rotation;
  model.select('gun-shotgun');
  model.step(1);
  assert.equal(model.rotation, turned);
  model.reset('barber');
  assert.equal(model.rotation, 0);
});
