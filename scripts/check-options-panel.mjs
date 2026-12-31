// Options layout and effect isolation, using the game's actual applyOptions function with scene spies.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop and mobile screenshots.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { transform } from 'esbuild';
const { chromium } = await import('playwright-core');
const main = await readFile(new URL('../client/src/main.ts', import.meta.url), 'utf8');
const start = main.indexOf('function applyOptions('), end = main.indexOf('\nconst townPlanner =', start);
assert.ok(start >= 0 && end > start);
const { code: applyOptions } = await transform(main.slice(start, end), { loader: 'ts' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Use the same HMR-versioned registries as OptionsPanel, even while other workspace work is live.
  await page.route('**/src/ui/OptionsPanel.ts*', async route => {
    const response = await route.fetch();
    const body = await response.text();
    const registry = /from "([^"]*\/cultureRegistry\.ts[^"]*)"/.exec(body)?.[1];
    const styles = /from "([^"]*\/CityStyle\.ts[^"]*)"/.exec(body)?.[1];
    assert.ok(registry && styles);
    await route.fulfill({ response, body: body + `\nexport const optionsQaRegistry = await import(${JSON.stringify(registry)});\nexport const optionsQaStyles = await import(${JSON.stringify(styles)});` });
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { OptionsPanel, optionsQaRegistry, optionsQaStyles } from '/src/ui/OptionsPanel.ts';
    import { optionsEffects } from '/src/ui/optionsEffects.ts';
    const { registerCulture } = optionsQaRegistry;
    const { registerCityStyle, buildCityStyleFromPalette } = optionsQaStyles;
    document.body.style.background = '#12231c'; localStorage.removeItem('cityzen_options');
    const calls = [], changes = [], culture = { id: 'modern', rules: {} };
    const spy = name => (...args) => calls.push({ name, args });
    const methods = (group, names) => Object.fromEntries(names.map(name => [name, spy(group + '.' + name)]));
    const gridHelper = {}, gridShown = options => options.showGrid;
    const messageManager = methods('messages', ['setToastsEnabled']);
    const sceneManager = { renderer: { shadowMap: {} }, post: {}, ...methods('scene', ['setAdaptiveResolution']) };
    const setActiveCulture = id => { calls.push({ name: 'culture', args: [id] }); return culture; }, getActiveCulture = () => culture;
    const cityState = null, isReadOnlyCity = false, playerId = 'qa';
    const syncTownEra = spy('townEra'), refreshClimate = spy('climate'), syncBuildMenus = spy('buildMenus');
    const resourceBar = methods('resources', ['setCulture', 'setUnlimitedMoney']);
    const carManager = methods('cars', ['setEnabled', 'setMaxCars']), boatManager = methods('boats', ['setEnabled', 'setMaxBoats']), trainManager = methods('trains', ['setEnabled']);
    const regionView = methods('region', ['setTraffic', 'setLook']), cityRenderer = methods('city', ['setLook', 'setHistoricalSymbols']);
    const setHistoricalSymbolsSetting = spy('historicalSymbols'), setTreesVisible = spy('trees'), setTerrainRelief = spy('terrain'), refreshHeightField = spy('heightField');
    const buildMode = methods('build', ['setStyle', 'setUnlimitedMoney']), cameraController = methods('camera', ['setView', 'setPanSpeed']);
    const dayCycle = methods('day', ['setSource']), CarLights = {}, gameClient = methods('game', ['setUnlimitedMoney']), syncAutoMaintenance = spy('maintenance');
    const soundManager = methods('sound', ['setEnabled', 'setMasterVolume', 'setMusicVolume', 'setSfxVolume', 'setAmbienceVolume', 'setMusicEnabled', 'setSfxEnabled', 'setAmbienceEnabled']);
    const soundControl = methods('sound', ['sync']);
    ${applyOptions}
    let panel;
    const changed = (options, reason) => { changes.push({ options: { ...options }, reason }); applyOptions(options, reason); };
    panel = new OptionsPanel(document.getElementById('ui-root'), changed);
    window.qa = { panel, calls, changes, clear: () => { calls.length = changes.length = 0; },
      addDlc() { registerCityStyle('culture:options-qa', buildCityStyleFromPalette('Marmalade palette', 'classic', {})); registerCulture({ id: 'options-qa', name: 'Marmalade Republic', baseStyle: 'classic', styleId: 'culture:options-qa' }); },
      reopen() { panel.dispose(); panel = new OptionsPanel(document.getElementById('ui-root'), changed); this.panel = panel; panel.show(); },
    };
    panel.show();
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.locator('.options-game:visible').waitFor();
  const ready = () => page.getByText('Changes apply automatically.', { exact: true }).waitFor();
  const layout = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('.options-game'), header: rect('.options-game-header'), body: rect('.options-game-body'), footer: rect('.options-game-footer') };
  });
  const initial = await layout();
  if (process.env.SHOT_DIR) { await mkdir(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: `${process.env.SHOT_DIR}/options-desktop.png` }); }
  for (const category of ['view', 'graphics', 'sound', 'play', 'world']) {
    await page.locator('#options-tab-' + category).click();
    assert.deepEqual(await layout(), initial, 'category changes keep the same panel geometry');
    assert.equal(await page.locator('#options-tab-' + category).getAttribute('aria-selected'), 'true');
  }
  await page.locator('#options-tab-sound').click();
  await page.evaluate(() => {
    qa.clear(); window.keptSlider = document.querySelector('#opt-music-vol');
    keptSlider.focus();
    for (let i = 1; i <= 20; i++) { keptSlider.value = String(i * 5); keptSlider.dispatchEvent(new Event('input')); }
  });
  assert.equal(await page.locator('#opt-music-vol-val').textContent(), '100', 'slider text updates immediately');
  assert.equal(await page.evaluate(() => qa.changes.length), 0, 'the input handler does not rebuild the scene');
  await ready();
  assert.equal(await page.evaluate(() => qa.changes.length), 1, 'rapid audio edits coalesce');
  assert.deepEqual(await page.evaluate(() => qa.changes[0].reason.changedKeys), ['musicVolume']);
  assert.ok(await page.evaluate(() => qa.calls.length > 0 && qa.calls.every(call => call.name.startsWith('sound.'))), 'volume only touches sound; no terrain, culture, traffic or camera resets');
  assert.equal(await page.evaluate(() => keptSlider.isConnected && document.activeElement === keptSlider), true);
  assert.deepEqual(await layout(), initial);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/options-sound.png` });

  await page.locator('#options-tab-view').click();
  await page.evaluate(() => qa.clear());
  await page.locator('#opt-cam-speed').evaluate(el => { el.value = '55'; el.dispatchEvent(new Event('input')); });
  await ready();
  assert.deepEqual(await page.evaluate(() => qa.calls.map(call => call.name)), ['camera.setPanSpeed']);
  await page.evaluate(() => qa.clear());
  await page.locator('#opt-cars').uncheck();
  await ready();
  assert.ok(await page.evaluate(() => qa.calls.every(call => /^(cars|boats|trains|region\.setTraffic)/.test(call.name))), 'traffic changes do not rebuild scenery');
  assert.deepEqual(await layout(), initial);

  await page.locator('#options-tab-world').click();
  await page.evaluate(() => {
    qa.clear(); const slider = document.querySelector('#opt-terrain'); slider.focus();
    for (let value = 0; value <= 200; value += 25) { slider.value = String(value); slider.dispatchEvent(new Event('input')); }
  });
  assert.equal(await page.locator('#opt-terrain-val').textContent(), '200');
  assert.equal(await page.evaluate(() => qa.changes.length), 0);
  await page.locator('#opt-terrain').dispatchEvent('change');
  await ready();
  assert.equal(await page.evaluate(() => qa.changes.length), 1);
  assert.deepEqual(await page.evaluate(() => qa.calls.map(call => call.name)), ['terrain', 'heightField']);
  await page.evaluate(() => qa.clear());
  await page.locator('#opt-skyline').evaluate(el => { el.value = '150'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await ready();
  assert.deepEqual(await page.evaluate(() => qa.calls.map(call => call.name)), ['city.setLook', 'region.setLook']);
  assert.equal(await page.evaluate(() => qa.calls[0].args[0].skyline), 1.5);
  assert.deepEqual(await layout(), initial);

  await page.locator('#opt-culture').focus();
  await page.evaluate(() => { window.cultureElement = document.querySelector('#opt-culture'); qa.addDlc(); });
  assert.equal(await page.evaluate(() => document.activeElement === cultureElement && cultureElement.isConnected), true, 'DLC registration preserves the picker and focus');
  assert.deepEqual(await layout(), initial);
  await page.evaluate(() => qa.clear());
  await page.locator('#opt-culture').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), true, 'Escape closes the era list before the panel');
  await page.locator('#opt-culture').click();
  await page.locator('[data-era-id="options-qa"]').click();
  await ready();
  assert.equal(await page.evaluate(() => qa.changes.at(-1).reason.cultureChanged), true, 'explicit era choices still persist to the current town');
  assert.equal(await page.evaluate(() => qa.panel.getOptions().cityStyle), 'culture:options-qa');
  await page.getByRole('button', { name: 'Reset Defaults', exact: true }).click();
  await ready();
  const defaults = await page.evaluate(() => qa.panel.getOptions());
  assert.equal(defaults.skyline, 100); assert.equal(defaults.musicVolume, 70); assert.equal(defaults.showCars, true);
  assert.deepEqual(await layout(), initial, 'reset does not rebuild the controls or move the panel');

  await page.locator('#options-tab-play').click();
  await page.evaluate(() => qa.clear());
  await page.locator('#opt-toasts').uncheck();
  await ready();
  assert.deepEqual(await page.evaluate(() => qa.calls.map(call => call.name)), ['messages.setToastsEnabled']);
  await page.evaluate(() => qa.reopen());
  assert.equal(await page.evaluate(() => qa.panel.getOptions().showToasts), false, 'settings survive reopening');
  await page.locator('#options-tab-world').focus();
  await page.keyboard.press('End');
  assert.equal(await page.locator('#options-tab-play').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('#options-tab-sound').getAttribute('aria-selected'), 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'mobile has no horizontal overflow');
  await page.locator('#opt-music-vol').scrollIntoViewIfNeeded();
  const mobile = await layout();
  const scroll = await page.locator('.options-pages').evaluate(el => el.scrollTop);
  await page.locator('#opt-music-on').evaluate(el => { if (el.checked) el.click(); });
  await ready();
  assert.deepEqual(await layout(), mobile);
  assert.equal(await page.locator('.options-pages').evaluate(el => el.scrollTop), scroll, 'toggling audio preserves the page scroll');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/options-mobile.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  await page.evaluate(() => qa.panel.show());
  await page.getByRole('button', { name: 'Back to game', exact: true }).click();
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  await page.evaluate(() => qa.panel.dispose());
  assert.deepEqual(errors, []);
  console.log('PASS: fixed categories/controls, isolated real scene effects, coalesced sliders, DLC focus/restoration, reset/persistence, keyboard navigation, mobile');
} finally { await browser.close(); }
