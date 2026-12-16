/** How often a game left open asks whether a new version is out. */
const CHECK_EVERY_MS = 15 * 60_000;

/**
 * Calls `onReady` each time a new version of the game has been downloaded and will run on the next
 * load. The service worker takes over as soon as it is installed, but this page keeps the old code.
 */
export function watchForUpdates(container: ServiceWorkerContainer, onReady: () => void): void {
  // On a first visit the worker takes over a page that is already up to date.
  let updating = !!container.controller;
  container.addEventListener('controllerchange', () => {
    if (updating) onReady();
    updating = true;
  });

  // Browsers look for a new worker when a page loads, which a long game never does again.
  let checkedAt = Date.now();
  const check = () => {
    if (document.visibilityState === 'hidden' || Date.now() - checkedAt < CHECK_EVERY_MS) return;
    checkedAt = Date.now();
    // Offline, or the site is down: the next check will do.
    void container.getRegistration().then(registration => registration?.update()).catch(() => {});
  };
  setInterval(check, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', check);
}

/** A bar saying that a new version is ready, until the player reloads or puts it off. */
export class UpdateNotice {
  private bar = document.createElement('div');

  constructor(parent: HTMLElement, onReload: () => Promise<void>) {
    this.bar.className = 'update-notice';
    this.bar.setAttribute('role', 'status');
    this.bar.hidden = true;
    const text = document.createElement('span');
    text.textContent = 'New version available';
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'hud-button update-notice-reload';
    reload.textContent = 'Reload';
    reload.addEventListener('click', () => {
      reload.disabled = true;
      void onReload();
    });
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'hud-button';
    later.textContent = 'Later';
    later.addEventListener('click', () => { this.bar.hidden = true; });
    this.bar.append(text, reload, later);
    parent.append(this.bar);
  }

  show(): void {
    this.bar.hidden = false;
  }
}
