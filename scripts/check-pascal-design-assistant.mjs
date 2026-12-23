// Drives the AI design assistant in the in-browser building editor with a scripted model:
// the plan is carried out by Pascal's agent tools, a refused step gets a second turn, and
// Undo takes the edits back. Needs the game's dev server and `npm run pascal:build`.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { PascalBuildingEditor } from '/src/ui/PascalBuildingEditor.ts';
    import { localPascalConnection } from '/src/desktop/pascalConnection.ts';
    const applied = [], asked = [];
    // Stands in for the language model: plans from the ids in the report it is given.
    const engine = {
      label: 'Scripted model',
      async complete(messages) {
        asked.push(messages);
        if (messages.length > 2) return '{"summary": "Nothing more to do", "steps": []}';
        const report = messages[1].content;
        const zone = report.match(/zone_\\w+/)[0], wall = report.match(/- (wall_\\w+)/)[1];
        return 'Sure:\\n' + JSON.stringify({ summary: 'Paints a wall and furnishes the room', steps: [
          { tool: 'paint', targets: [wall], color: '#b25a2c' },
          { tool: 'furnish_room', zoneId: zone, roomType: 'living' },
          { tool: 'place_in_room', zoneId: zone, assetId: 'plant' },
          { tool: 'delete_node', id: 'wall_missing' },
          { tool: 'clear_scene' },
        ] });
      },
      dispose() {},
    };
    let loaded = false;
    const useModel = async (what, run) => {
      if (!loaded) throw new Error('Load a model first');
      return run(engine, new AbortController().signal);
    };
    const editor = new PascalBuildingEditor(document.body, (id, plan) => applied.push({ id, plan }), () => {},
      () => localPascalConnection('/'), useModel);
    const button = document.createElement('button');
    button.textContent = 'Edit Design';
    button.style.cssText = 'position:fixed;z-index:3;left:20px;top:20px';
    button.onclick = () => editor.show('assistant-qa', { id: 'test-house', key: 'test-house' });
    document.body.append(button);
    window.qa = { applied, asked, load: () => { loaded = true; } };
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.evaluate(() => localStorage.removeItem('cityzen-pascal-projects:assistant-qa'));
  await page.getByRole('button', { name: 'Edit Design', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Building Design' });
  const frame = page.frameLocator('iframe[title="Pascal building editor"]');
  await frame.getByText('Ground floor', { exact: true }).first().waitFor({ timeout: 25000 });
  const items = () => page.evaluate(async () => {
    const id = new URL(document.querySelector('iframe').src).searchParams.get('project');
    const db = await new Promise((resolve, reject) => { const open = indexedDB.open('cityzen-pascal-local'); open.onsuccess = () => resolve(open.result); open.onerror = reject; });
    const scene = await new Promise(resolve => { const get = db.transaction('scenes').objectStore('scenes').get(id); get.onsuccess = () => resolve(get.result); });
    return Object.values(scene.graph.nodes).filter(node => node.type === 'item').length;
  });
  const before = await items();

  const request = dialog.getByRole('textbox', { name: 'Describe a change for the AI to make' });
  await request.fill('paint a wall and furnish the room');
  await request.press('Enter');
  await dialog.getByText(/No model is loaded/).waitFor();

  await page.evaluate(() => window.qa.load());
  await dialog.getByRole('button', { name: 'Ask AI' }).click();
  await dialog.getByText('Paints a wall and furnishes the room').waitFor();
  const log = dialog.locator('.pascal-editor-ai-log');
  await dialog.getByRole('button', { name: 'Ask AI' }).waitFor();
  const text = await log.innerText();
  console.log(text);
  assert.match(text, /✓ paint:/);
  assert.match(text, /✓ furnish room:/);
  assert.match(text, /✓ place in room:/);
  assert.match(text, /✗ delete node: Node not found/);
  assert.match(text, /Step 5: unknown tool "clear_scene"/);
  assert.doesNotMatch(text, /CityZen can’t show this version/);
  const asked = await page.evaluate(() => window.qa.asked.map(messages => messages.at(-1).content));
  assert.equal(asked.length, 2);
  assert.match(asked[1], /4\. delete_node: REFUSED\. Node not found/);
  assert.match(asked[1], /[1-9]\d* items \(the floor being viewed\)/);

  // The editor autosaves the result, and CityZen picks it up from there.
  await page.waitForFunction(() => window.qa.applied.length > 0, null, { timeout: 15000 });
  const furnished = await items();
  assert.ok(furnished > before + 1, `items ${before} -> ${furnished}`);

  await dialog.getByRole('button', { name: 'Undo AI changes' }).click();
  await dialog.getByText('The AI changes were undone.').waitFor();
  await page.waitForTimeout(4000);
  assert.equal(await items(), before);
  assert.deepEqual(errors, []);
  console.log(`ok: items ${before} -> ${furnished} -> ${before}`);
} finally {
  await browser.close();
}
