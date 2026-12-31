import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

registerHooks({
  resolve(s, c, n) {
    return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c);
  },
});

const { CLASSIC_BODY, DEFAULT_BODY, PlayerWallet, SHOP_ITEMS } = await import('../src/world/explore/PlayerWallet.ts');
const { paintMaskedHair } = await import('../src/world/explore/PlayerAppearance.ts');

interface Gltf {
  nodes: { name?: string }[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  scenes: { extras: Record<string, unknown> }[];
  materials: { name: string }[];
  meshes: { extras?: { targetNames?: string[] }; primitives: { material: number; attributes: Record<string, number>; targets?: Record<string, number>[] }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; min?: number[]; max?: number[] }[];
  bufferViews: { byteOffset?: number }[];
}

function glb(url: string) {
  const data = readFileSync(new URL(`../public/${url}`, import.meta.url));
  const length = data.readUInt32LE(12);
  const doc = JSON.parse(data.subarray(20, 20 + length).toString()) as Gltf;
  const floats = (index: number, width: number) => {
    const a = doc.accessors[index];
    const start = 28 + length + (doc.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count * width }, (_, i) => data.readFloatLE(start + i * 4));
  };
  return { doc, floats };
}

const joints = ({ doc }: ReturnType<typeof glb>) => doc.skins[0].joints.map(i => doc.nodes[i].name);
const outfits = SHOP_ITEMS.flatMap(item => item.shop === 'clothes' && item.modelUrl?.includes('/outfits/') ? [item.modelUrl] : []);

test('the clothes shop sells whole outfits', () => assert.equal(outfits.length, 7));

for (const url of outfits) {
  test(`${url} hangs on the explorer's own skeleton, with the player's head`, () => {
    const base = glb('models/explorer/explorer.glb'), outfit = glb(url);
    assert.deepEqual(joints(outfit), joints(base));
    assert.deepEqual(outfit.floats(outfit.doc.skins[0].inverseBindMatrices, 16), base.floats(base.doc.skins[0].inverseBindMatrices, 16));
    const names = outfit.doc.materials.map(m => m.name);
    assert.ok(names.includes('player_head') && names.includes('outfit_body'));
    assert.equal(names.includes('outfit_hat'), names.includes('player_head_hat'), 'a hat comes with the head that goes under it');
    // PlayerAppearance would repaint these as if they were explorer.glb's.
    assert.ok(!names.some(name => ['body', 'head', 'opacity'].includes(name)));
    const spots = outfit.doc.meshes.flatMap(m => m.primitives.map(p => outfit.doc.accessors[p.attributes.POSITION]));
    const low = Math.min(...spots.map(a => a.min![1])), high = Math.max(...spots.map(a => a.max![1]));
    assert.ok(Math.abs(low) < 0.01, `soles at ${low}`);
    assert.ok(high > 1.75 && high < 1.9, `top at ${high}`);
    for (const p of outfit.doc.meshes.flatMap(m => m.primitives)) {
      const weights = outfit.floats(p.attributes.WEIGHTS_0, 4);
      for (let i = 0; i < weights.length; i += 4)
        assert.ok(Math.abs(weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3] - 1) < 1e-4);
    }
  });
}

for (const url of [DEFAULT_BODY, CLASSIC_BODY, ...outfits]) {
  test(`${url} can be barbered and tattooed`, () => {
    const { doc } = glb(url);
    const named = (name: string) => doc.meshes.find(m => doc.materials[m.primitives[0].material].name === name);
    const head = named(url === DEFAULT_BODY ? 'explorer_man' : 'player_head');
    assert.deepEqual(head?.extras?.targetNames, ['crop']);
    assert.equal(head?.primitives[0].targets?.length, 1);
    const gloved = /firefighter|farmer/.test(url);
    for (const ink of ['star', 'tear', 'rose', ...gloved ? [] : ['anchor', 'bands']])
      assert.ok(named(`tattoo_${ink}`) ?? named(`tattoo_${ink}_bare`), `nowhere for the ${ink}`);
  });
}

test('a recoloured outfit is worn by the player, not by somebody else', () => {
  const wallet = new PlayerWallet('w', { getItem: () => null, setItem: () => {} });
  assert.equal(wallet.getLook().modelUrl, DEFAULT_BODY);
  wallet.buy('outfit-navy');
  assert.equal(wallet.getLook().modelUrl, CLASSIC_BODY);
  // Painted by PlayerAppearance, which knows this sheet by name.
  assert.ok(glb(CLASSIC_BODY).doc.materials.some(m => m.name === 'body'));
});

test('dye and clippers touch only the hair', () => {
  const brown = [54, 38, 19, 255];
  const paint = (hair: { shade?: number; crop?: number }) => {
    const data = new Uint8ClampedArray([...brown, ...brown]);
    paintMaskedHair({ data, width: 2, height: 1 }, new Uint8Array([255, 0]), hair);
    return [[...data.slice(0, 4)], [...data.slice(4)]];
  };
  const [blue, skin] = paint({ shade: 0x2f6fe0 });
  assert.ok(blue[2] > blue[0] * 2);
  assert.deepEqual(skin, brown);
  assert.ok(paint({ crop: 0.8 })[0][0] > 90, 'stubble is nearly the colour of the scalp');
  assert.deepEqual(paint({})[0], brown);
});

test('the police officer wears the city badge, not a real force\'s', () => {
  const { doc } = glb('models/workers/police.glb');
  assert.equal((doc as unknown as { asset: { extras?: { badge?: string } } }).asset.extras?.badge, 'city');
});
