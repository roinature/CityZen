// Isolated UI check; requires the Vite dev server and Playwright.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  import { MessageManager } from '/src/ui/MessageManager.ts';
  document.body.classList.add('in-city');
  document.body.style.background = '#7b985e';
  const root = document.querySelector('#ui-root');
  const hud = document.createElement('div'); hud.className = 'city-hud'; root.append(hud);
  const qa = window.qa = { clicked: [], read: [] };
  qa.manager = new MessageManager(hud, {
    onMessageRead: id => qa.read.push(id), onMessageClick: msg => qa.clicked.push(msg.id)
  });
  qa.add = (id, extra = {}) => qa.manager.addMessage({ id, type: 'system_alert',
    category: 'system', priority: 'critical', title: 'Sewage Overflow — Disaster!',
    content: 'Toxic sewage overflow condemned a building. Build a Sewage Station or Plant.',
    createdAt: Date.now(), isRead: false, displayType: 'banner', ...extra });
` }));
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa?.manager);
  await page.evaluate(() => window.qa.add('sewage'));
  const inbox = page.getByRole('button', { name: /Alerts, .* unread/ });
  await inbox.waitFor();
  assert.equal(await page.locator('.message-banner').count(), 0);
  await page.locator('.message-notification.enter').waitFor();
  await page.waitForTimeout(4500);
  assert.equal(await page.locator('.message-notification').count(), 0, 'Toast disappears after four seconds');
  assert.equal(await inbox.getAttribute('aria-label'), 'Alerts, 1 unread');
  await inbox.click();
  await page.locator('.message-history-item').waitFor();
  assert.match(await page.locator('.message-history-item').innerText(), /Build a Sewage Station/);
  await page.locator('.message-history-item').click();
  assert.deepEqual(await page.evaluate(() => window.qa.clicked), ['sewage']);
  assert.equal(await inbox.getAttribute('aria-label'), 'Alerts, 0 unread');
  await page.evaluate(() => { window.qa.add('sewage'); window.qa.add('second', {displayType: 'both'}); });
  assert.equal(await page.evaluate(() => window.qa.manager.getState().messages.length), 2, 'Duplicate IDs are ignored');
  assert.equal(await page.locator('.message-notification').count(), 1, 'Both display mode produces one toast');
  await page.locator('.notification-close').click();
  await page.waitForTimeout(400);
  assert.equal(await inbox.getAttribute('aria-label'), 'Alerts, 1 unread', 'Dismissing a toast preserves its unread history');
  await inbox.click();
  await page.getByRole('button', { name: 'Mark all read' }).click();
  assert.equal(await inbox.getAttribute('aria-label'), 'Alerts, 0 unread');
  await page.keyboard.press('Escape');
  assert.equal(await inbox.getAttribute('aria-expanded'), 'false');
  assert.equal(await inbox.evaluate(el => el === document.activeElement), true);

  await page.evaluate(() => { window.qa.manager.setNotificationLifetime(4000); window.qa.add('hover', {priority: 'medium'}); });
  const toast = page.locator('.message-notification');
  await page.evaluate(() => {
    const el = document.querySelector('.message-notification');
    window.qa.events = [];
    for (const type of ['mouseenter', 'mouseleave', 'focusin', 'focusout']) el.addEventListener(type, () => window.qa.events.push(type));
  });
  await toast.hover();
  await page.waitForTimeout(4500);
  assert.equal(await toast.count(), 1, 'Hover pauses the actual removal timer: ' + JSON.stringify(await page.evaluate(() => window.qa.events)));
  await page.mouse.move(0, 800);
  await page.waitForTimeout(2400);
  assert.equal(await toast.count(), 0, 'Toast expires after hover ends');
  await page.evaluate(() => { window.qa.manager.setNotificationLifetime(10000); window.qa.add('unsafe', {title: '<img src=x onerror=alert(1)>', content: '<b>Literal text</b>'}); });
  assert.equal(await page.locator('.notification-title img').count(), 0);
  await inbox.click();
  assert.equal(await page.locator('.message-history-item img').count(), 0);
  await page.screenshot({ path: '/tmp/cityzen-alerts-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await page.locator('.message-history-panel').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390, 'Mobile inbox fits viewport');
  await page.screenshot({ path: '/tmp/cityzen-alerts-mobile.png' });
  await page.evaluate(() => {
    window.qa.manager.clearAllMessages();
    for (let i = 0; i < 105; i++) window.qa.add('bulk-' + i);
  });
  assert.equal(await page.evaluate(() => window.qa.manager.getState().messages.length), 100);
  assert.equal(await page.locator('.message-notification:not(.exit)').count(), 3, 'Toast stack is bounded');
  await page.evaluate(() => window.qa.manager.clearMessagesByCategory('system'));
  assert.equal(await inbox.getAttribute('aria-label'), 'Alerts, 0 unread');
  await page.evaluate(() => {
    window.qa.add('read', {isRead: true, expiresAt: Date.now() - 1});
    window.qa.add('unread', {category: 'economy'});
    window.qa.manager.expireOldMessages();
  });
  assert.equal(await page.evaluate(() => window.qa.manager.getUnreadCount()), 1, 'Expiring read messages preserves the unread count');
  await page.evaluate(() => window.qa.manager.clearAllMessages());
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.message-notification').count(), 0);
  assert.match(await page.locator('.message-history-empty').innerText(), /No alerts yet/);
  assert.deepEqual(errors, []);
  console.log('Alert checks passed: toast expiry, inbox retention, read actions, deduplication, hover, keyboard, safe text, mobile layout, limits and cleanup.');
} finally { await browser.close(); }
