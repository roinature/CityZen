import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(s, c, n) {
    return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c);
  },
});

const {
  DEFAULT_BODY, PAYCHECK, PAY_SECONDS, PlayerWallet, SHOP_ITEMS, SHOP_KINDS, STARTING_CASH, itemsOf, shopKindFor, shopOpenAt, shopOpensAt,
} = await import('../src/world/explore/PlayerWallet.ts');
const { paintClothes, paintHair } = await import('../src/world/explore/PlayerAppearance.ts');

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('a new explorer starts with cash, their own clothes and a first car', () => {
  const wallet = new PlayerWallet('w', storage());
  assert.equal(wallet.cash, STARTING_CASH);
  assert.deepEqual(wallet.car(), { model: 'civic', paint: 0xf2f4f8 });
  assert.deepEqual(wallet.getLook(), { outfit: null, hair: {}, tattoos: [], clean: 1, gun: null, scuba: false, modelUrl: DEFAULT_BODY });
});

test('every kind of shop has something to sell, and every item a unique id', () => {
  for (const kind of SHOP_KINDS) assert.ok(itemsOf(kind).length > 0, kind);
  assert.equal(new Set(SHOP_ITEMS.map(item => item.id)).size, SHOP_ITEMS.length);
  const kinds = new Set(Array.from({ length: 200 }, (_, i) => shopKindFor(i / 200)));
  assert.deepEqual([...kinds].sort(), [...SHOP_KINDS].sort());
});

test('clothes are paid for once and worn again for free', () => {
  const wallet = new PlayerWallet('w', storage());
  assert.equal(wallet.buy('outfit-navy').ok, true);
  assert.equal(wallet.cash, STARTING_CASH - 180);
  assert.deepEqual(wallet.getLook().outfit, { jacket: 0x24365e, shirt: 0xe9e6dc, trousers: 0x6b6f76 });
  assert.equal(wallet.buy('outfit-navy').ok, false, 'already wearing it');
  assert.equal(wallet.buy('outfit-original').ok, true);
  assert.equal(wallet.buy('outfit-navy').ok, true);
  assert.equal(wallet.cash, STARTING_CASH - 180);
});

test('what cannot be afforded is refused and nothing changes', () => {
  const wallet = new PlayerWallet('w', storage());
  const result = wallet.buy('car-cheetah');
  assert.deepEqual(result, { ok: false, error: `You are $${(85000 - STARTING_CASH).toLocaleString('en-US')} short` });
  assert.equal(wallet.cash, STARTING_CASH);
  assert.equal(wallet.owns('car-cheetah'), false);
  assert.equal(wallet.car().model, 'civic');
});

test('a bought car becomes the one Drive mode starts in', () => {
  const wallet = new PlayerWallet('w', storage());
  wallet.earn(10000);
  assert.equal(wallet.buy('car-fiesta').ok, true);
  assert.deepEqual(wallet.car(), { model: 'fiesta', paint: 0x2f6fb0 });
  assert.equal(wallet.buy('car-civic').ok, true);
  assert.equal(wallet.car().model, 'civic');
  assert.equal(wallet.cash, STARTING_CASH + 10000 - 6500);
});

test('haircuts are paid for every visit; tattoos stay and add up', () => {
  const wallet = new PlayerWallet('w', storage());
  wallet.buy('hair-blue');
  wallet.buy('hair-trim');
  wallet.buy('hair-blue');
  assert.equal(wallet.cash, STARTING_CASH - 110 - 25 - 110);
  assert.deepEqual(wallet.getLook().hair, { shade: 0x2f6fe0 });
  wallet.buy('tattoo-star');
  wallet.buy('tattoo-anchor');
  assert.equal(wallet.buy('tattoo-star').ok, false);
  assert.deepEqual(wallet.getLook().tattoos, ['anchor', 'star']);
});

test('a gun is carried, and put away by choosing it again', () => {
  const wallet = new PlayerWallet('w', storage());
  wallet.buy('gun-pistol');
  assert.equal(wallet.getLook().gun, 'pistol');
  wallet.buy('gun-pistol');
  assert.equal(wallet.getLook().gun, null);
  assert.equal(wallet.cash, STARTING_CASH - 450);
});

test('clothes get dirty on foot and the laundry cleans them', () => {
  const wallet = new PlayerWallet('w', storage());
  assert.equal(wallet.buy('wash').ok, false, 'nothing to wash');
  let told = 0;
  wallet.subscribe(() => { told++; });
  for (let i = 0; i < 300; i++) wallet.wear(1);
  assert.ok(Math.abs(wallet.cleanliness - 0.5) < 1e-9);
  assert.equal(wallet.getLook().clean, 0.5);
  assert.equal(told, 5, 'told once for each step that shows');
  for (let i = 0; i < 1000; i++) wallet.wear(1);
  assert.equal(wallet.cleanliness, 0);
  assert.equal(wallet.buy('wash').ok, true);
  assert.equal(wallet.cleanliness, 1);
  assert.equal(wallet.cash, STARTING_CASH - 12);
});

test('time spent exploring is paid by the minute', () => {
  const wallet = new PlayerWallet('w', storage());
  assert.equal(wallet.work(PAY_SECONDS - 1), 0);
  assert.equal(wallet.work(1.5), PAYCHECK);
  assert.equal(wallet.work(PAY_SECONDS * 2), PAYCHECK * 2);
  assert.equal(wallet.cash, STARTING_CASH + PAYCHECK * 3);
});

test('the wallet survives a reload, apart for each world, and shrugs off a damaged save', () => {
  const disk = storage();
  const wallet = new PlayerWallet('world-a', disk);
  wallet.buy('outfit-bomber');
  wallet.buy('gun-revolver');
  wallet.buy('hair-buzz');
  const again = new PlayerWallet('world-a', disk);
  assert.equal(again.cash, wallet.cash);
  assert.deepEqual(again.getLook(), wallet.getLook());
  assert.equal(new PlayerWallet('world-b', disk).cash, STARTING_CASH);
  disk.setItem('world-a', '{"cash":-5,"owned":["nonsense"],"outfit":"car-cheetah","car":"car-cheetah","gun":"gun-rifle"}');
  const mended = new PlayerWallet('world-a', disk);
  assert.equal(mended.cash, STARTING_CASH);
  assert.equal(mended.car().model, 'civic');
  assert.deepEqual(mended.getLook(), { outfit: null, hair: {}, tattoos: [], clean: 1, gun: null, scuba: false, modelUrl: DEFAULT_BODY });
});

/** A 1024 sheet, black but for one pixel, to ask what happens to that pixel. */
function pixelAt(u: number, v: number, color: [number, number, number]) {
  const size = 64, data = new Uint8ClampedArray(size * size * 4);
  const i = (Math.floor(v / 16) * size + Math.floor(u / 16)) * 4;
  data.set([...color, 255], i);
  return { pixels: { data, width: size, height: size }, read: () => [...data.slice(i, i + 3)] };
}

test('an outfit recolours the jacket, shirt and jeans, and leaves hands, shoes and belt alone', () => {
  const outfit = { jacket: 0xff0000, shirt: 0x00ff00, trousers: 0x0000ff };
  const paint = (u: number, v: number, color: [number, number, number]) => {
    const { pixels, read } = pixelAt(u, v, color);
    paintClothes(pixels, { outfit, clean: 1 });
    return read();
  };
  assert.deepEqual(paint(500, 200, [70, 72, 66]), [255, 0, 0], 'jacket back');
  assert.deepEqual(paint(510, 600, [150, 80, 55]), [0, 255, 0], 'shirt front');
  assert.deepEqual(paint(150, 200, [40, 70, 95]), [0, 0, 255], 'jeans');
  assert.deepEqual(paint(150, 16, [110, 60, 40]), [110, 60, 40], 'belt');
  assert.deepEqual(paint(120, 920, [230, 170, 140]), [230, 170, 140], 'hand');
  assert.deepEqual(paint(300, 900, [45, 25, 20]), [45, 25, 20], 'shoe');
  assert.deepEqual(paint(310, 910, [170, 100, 80]), [170, 100, 80], 'shoe upper');
  assert.deepEqual(paint(500, 910, [150, 80, 55]), [0, 255, 0], 'shirt hem');
});

test('dirt dulls the clothes without an outfit, and hair takes its dye', () => {
  const cloth = pixelAt(500, 200, [70, 72, 66]);
  paintClothes(cloth.pixels, { outfit: null, clean: 0 });
  assert.notDeepEqual(cloth.read(), [70, 72, 66]);
  const same = pixelAt(500, 200, [70, 72, 66]);
  paintClothes(same.pixels, { outfit: null, clean: 1 });
  assert.deepEqual(same.read(), [70, 72, 66]);

  const hair = pixelAt(150, 150, [55, 42, 32]);
  paintHair(hair.pixels, { shade: 0x2f6fe0 });
  const [r, , b] = hair.read();
  assert.ok(b > r * 2, 'blue hair');
  const face = pixelAt(500, 300, [55, 42, 32]);
  paintHair(face.pixels, { shade: 0x2f6fe0 });
  assert.deepEqual(face.read(), [55, 42, 32], 'brows keep their colour');
});

test('shops keep their hours, and the laundromat and gun shop never close', () => {
  assert.equal(shopOpenAt('clothes', 8.99), false);
  assert.equal(shopOpenAt('clothes', 9), true);
  assert.equal(shopOpenAt('clothes', 18.99), true);
  assert.equal(shopOpenAt('clothes', 19), false);
  assert.equal(shopOpenAt('tattoo', 23.9), true);
  assert.equal(shopOpenAt('tattoo', 0.5), false);
  for (const hour of [0, 3, 12, 23.99]) {
    assert.equal(shopOpenAt('laundry', hour), true);
    assert.equal(shopOpenAt('guns', hour), true);
  }
  assert.equal(shopOpensAt('barber'), '09:00');
  assert.equal(shopOpensAt('laundry'), null);
  assert.equal(shopOpensAt('guns'), null);
});

test('a saddle is bought once, rides on the horse, and is remembered', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const wallet = new PlayerWallet('saddles', storage);
  assert.equal(wallet.saddle(), 'farm');
  assert.ok(wallet.buy('saddle-western').ok);
  assert.equal(wallet.saddle(), 'western');
  assert.equal(wallet.cash, STARTING_CASH - 1200);
  assert.ok(wallet.buy('saddle-farm').ok);
  assert.ok(wallet.buy('saddle-western').ok, 'an owned saddle goes back on for free');
  assert.equal(wallet.cash, STARTING_CASH - 1200);
  assert.equal(new PlayerWallet('saddles', storage).saddle(), 'western');
});
