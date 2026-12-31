import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CULTURE_ID, type CultureConfig } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

class FakeElement {
  className = '';
  style: Record<string, string> = {};
  value = '';
  checked = false;
  textContent = '';
  children: FakeElement[] = [];
  private _innerHTML = '';
  private byId = new Map<string, FakeElement>();

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.byId.clear();
    const idRe = /\bid="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = idRe.exec(html)) !== null) {
      this.byId.set(m[1], new FakeElement());
    }
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  append(...children: FakeElement[]): void {
    this.children.push(...children);
  }

  setAttribute(): void {}

  replaceChildren(): void {
    this.children = [];
  }

  addEventListener(): void {}
  querySelectorAll(): FakeElement[] { return []; }
  remove(): void {}

  querySelector(selector: string): FakeElement | null {
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.byId.get(id) ?? null;
    }
    return null;
  }
}

function installFakeDom(initialStorage: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initialStorage));
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => new FakeElement(),
  };
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
  };
  return store;
}

const { registerCulture, unregisterCulture, setActiveCulture } = await import('../src/cart/cultureRegistry.ts');
const { buildCityStyleFromPalette, registerCityStyle, unregisterCityStyle } = await import('../src/world/CityStyle.ts');
const { OptionsPanel } = await import('../src/ui/OptionsPanel.ts');

const ROME_STYLE_ID = 'culture:imperial-rome';
const ROME: CultureConfig = {
  id: 'imperial-rome',
  name: 'Imperial Rome',
  baseStyle: 'classic',
  styleId: ROME_STYLE_ID,
};
const EGYPT: CultureConfig = {
  id: 'age-of-pyramids',
  name: 'Age of Pyramids',
  baseStyle: 'classic',
};

describe('OptionsPanel DLC refresh persistence', () => {
  it('keeps a saved DLC culture when syncCulture runs before async DLC mount finishes', () => {
    const store = installFakeDom({
      cityzen_options: JSON.stringify({
        cultureId: 'imperial-rome',
        cityStyle: ROME_STYLE_ID,
      }),
    });
    const emitted: Array<{ cultureId: string; cityStyle: string }> = [];
    const panel = new OptionsPanel(new FakeElement() as unknown as HTMLElement, (opts) => {
      emitted.push({ cultureId: opts.cultureId, cityStyle: opts.cityStyle });
    });

    try {
      // Simulate city loading from IndexedDB before DLC carts finish mounting
      panel.syncCulture('imperial-rome');
      assert.equal(panel.getOptions().cultureId, 'imperial-rome');
      assert.equal(JSON.parse(store.get('cityzen_options')!).cultureId, 'imperial-rome');

      // Mounting an unrelated DLC first must not clobber the pending DLC
      registerCulture(EGYPT);
      assert.equal(panel.getOptions().cultureId, 'imperial-rome');

      // Mounting the saved DLC restores both style and culture and notifies listeners
      registerCityStyle(ROME_STYLE_ID, buildCityStyleFromPalette('Imperial Rome', 'classic', {}));
      registerCulture(ROME);

      assert.equal(panel.getOptions().cultureId, 'imperial-rome');
      assert.equal(panel.getOptions().cityStyle, ROME_STYLE_ID);
      assert.equal(emitted.at(-1)?.cultureId, 'imperial-rome');
      assert.equal(emitted.at(-1)?.cityStyle, ROME_STYLE_ID);
      assert.equal(JSON.parse(store.get('cityzen_options')!).cultureId, 'imperial-rome');
      assert.equal(JSON.parse(store.get('cityzen_options')!).cityStyle, ROME_STYLE_ID);
    } finally {
      panel.dispose();
      unregisterCulture(ROME.id);
      unregisterCulture(EGYPT.id);
      unregisterCityStyle(ROME_STYLE_ID);
      setActiveCulture(DEFAULT_CULTURE_ID);
    }
  });

  it('restores a town DLC culture on mount even when localStorage previously held Modern', () => {
    const store = installFakeDom({
      cityzen_options: JSON.stringify({
        cultureId: DEFAULT_CULTURE_ID,
        cityStyle: 'classic',
      }),
    });
    const emitted: Array<{ cultureId: string; cityStyle: string }> = [];
    const panel = new OptionsPanel(new FakeElement() as unknown as HTMLElement, (opts) => {
      emitted.push({ cultureId: opts.cultureId, cityStyle: opts.cityStyle });
    });

    try {
      // Entering a saved Roman town before the Roman DLC mounts
      panel.syncCulture('imperial-rome');
      assert.equal(panel.getOptions().cultureId, 'imperial-rome');

      registerCityStyle(ROME_STYLE_ID, buildCityStyleFromPalette('Imperial Rome', 'classic', {}));
      registerCulture(ROME);

      assert.equal(panel.getOptions().cultureId, 'imperial-rome');
      assert.equal(panel.getOptions().cityStyle, ROME_STYLE_ID);
      assert.equal(emitted.at(-1)?.cultureId, 'imperial-rome');
      assert.equal(JSON.parse(store.get('cityzen_options')!).cultureId, 'imperial-rome');
    } finally {
      panel.dispose();
      unregisterCulture(ROME.id);
      unregisterCityStyle(ROME_STYLE_ID);
      setActiveCulture(DEFAULT_CULTURE_ID);
    }
  });

  it('clears a pending DLC culture when entering a Modern town', () => {
    const store = installFakeDom({
      cityzen_options: JSON.stringify({
        cultureId: 'imperial-rome',
        cityStyle: ROME_STYLE_ID,
      }),
    });
    const emitted: Array<{ cultureId: string; cityStyle: string }> = [];
    const panel = new OptionsPanel(new FakeElement() as unknown as HTMLElement, (opts) => {
      emitted.push({ cultureId: opts.cultureId, cityStyle: opts.cityStyle });
    });

    try {
      panel.syncCulture(DEFAULT_CULTURE_ID);
      assert.equal(panel.getOptions().cultureId, DEFAULT_CULTURE_ID);
      assert.equal(JSON.parse(store.get('cityzen_options')!).cultureId, DEFAULT_CULTURE_ID);

      // Mounting Rome later must not override the Modern town
      const countBefore = emitted.length;
      registerCityStyle(ROME_STYLE_ID, buildCityStyleFromPalette('Imperial Rome', 'classic', {}));
      registerCulture(ROME);

      assert.equal(panel.getOptions().cultureId, DEFAULT_CULTURE_ID);
      assert.equal(emitted.length, countBefore);
    } finally {
      panel.dispose();
      unregisterCulture(ROME.id);
      unregisterCityStyle(ROME_STYLE_ID);
      setActiveCulture(DEFAULT_CULTURE_ID);
    }
  });

  it('marks explicit setCulture changes with cultureChanged so the active town persists its era', () => {
    installFakeDom();
    const reasons: Array<boolean> = [];
    const panel = new OptionsPanel(new FakeElement() as unknown as HTMLElement, (_opts, reason) => {
      reasons.push(Boolean(reason?.cultureChanged));
    });

    try {
      registerCityStyle(ROME_STYLE_ID, buildCityStyleFromPalette('Imperial Rome', 'classic', {}));
      registerCulture(ROME);

      // Initial emit is not an explicit culture change
      assert.equal(reasons.at(-1), false);

      // Explicit user selection from Options / DLC catalog sets cultureChanged: true
      panel.setCulture(ROME.id);
      assert.equal(reasons.at(-1), true);
      assert.equal(panel.getOptions().cultureId, ROME.id);
    } finally {
      panel.dispose();
      unregisterCulture(ROME.id);
      unregisterCityStyle(ROME_STYLE_ID);
      setActiveCulture(DEFAULT_CULTURE_ID);
    }
  });
});
