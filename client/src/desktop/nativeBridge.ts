/**
 * The page side of the desktop (Wails v3) app: native file dialogs, the system
 * browser, `cityzen://` links and saving before quit. The Go side is
 * `desktop_service.go`.
 */

import type { PascalConnection } from './pascalConnection.js';

/** Served by the Wails asset server at run time, so it is never bundled. */
const RUNTIME_URL = '/wails/runtime.js';
const SERVICE = 'main.DesktopService';

interface WailsRuntime {
  Call: { ByName(method: string, ...args: unknown[]): Promise<unknown> };
  Events: { On(name: string, handler: () => void): () => void };
}

export interface DesktopBridge {
  /** Show the save dialog. Resolves false if the player cancelled it. */
  openPascal(): Promise<PascalConnection>;
  saveBackup(defaultFilename: string, content: string): Promise<boolean>;
  /** Show the open dialog. Resolves null if the player cancelled it. */
  openBackup(): Promise<string | null>;
  /** The same two dialogs for a cart, a PNG file. */
  saveCart(defaultFilename: string, content: Uint8Array): Promise<boolean>;
  openCart(): Promise<Uint8Array | null>;
}

export interface DesktopHandlers {
  /** A `cityzen://` link was opened, including the one that launched the app. */
  onOpenUrl(url: string): void;
  /** The app is about to quit; it waits (briefly) for this to finish. */
  onBeforeQuit(): Promise<void>;
}

/** Go's byte slices cross to the page as base64. */
function toBase64(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',', 2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes as BlobPart]));
  });
}

/** Resolves null when the desktop build is running outside Wails, e.g. in a browser tab. */
export async function connectDesktop(handlers: DesktopHandlers): Promise<DesktopBridge | null> {
  let runtime: WailsRuntime;
  try {
    runtime = await import(/* @vite-ignore */ RUNTIME_URL) as WailsRuntime;
  } catch (err) {
    console.warn('[desktop] Wails runtime unavailable:', err);
    return null;
  }

  const call = <T>(method: string, ...args: unknown[]): Promise<T> =>
    runtime.Call.ByName(`${SERVICE}.${method}`, ...args) as Promise<T>;
  const report = (err: unknown): void => console.error('[desktop]', err);

  // Links must open in the player's browser, not replace the game in this window.
  document.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('a[target="_blank"]');
    if (!(link instanceof HTMLAnchorElement) || !/^https?:$/.test(link.protocol)) return;
    event.preventDefault();
    call('OpenExternalURL', link.href).catch(report);
  });

  // Go holds the link until the page takes it, so one that arrives early is not lost.
  const takeLaunchUrl = (): void => {
    call<string>('ConsumeLaunchURL').then((url) => {
      if (url) handlers.onOpenUrl(url);
    }).catch(report);
  };
  runtime.Events.On('cityzen:open-url', takeLaunchUrl);

  runtime.Events.On('cityzen:before-quit', () => {
    handlers.onBeforeQuit().catch(report).finally(() => {
      call('ConfirmQuit').catch(report);
    });
  });
  call('FrontendReady').catch(report);
  takeLaunchUrl();

  return {
    openPascal: async () => ({
      origin: await call<string>('StartPascalEditor'),
      key: 'cityzen-desktop',
      openProject: id => call<void>('OpenPascalProject', id),
      onWindowClosed: handler => runtime.Events.On('cityzen:pascal-closed', handler),
      request: async (id, body, signal) => {
        signal.throwIfAborted();
        const reply = await call<{ status: number; body: string }>('PascalScene', id ?? '', body ?? '');
        signal.throwIfAborted();
        return new Response(reply.body, { status: reply.status });
      },
    }),
    saveBackup: (defaultFilename, content) => call<boolean>('SaveBackup', defaultFilename, content),
    openBackup: async () => (await call<string>('OpenBackup')) || null,
    saveCart: async (defaultFilename, content) => call<boolean>('SaveCart', defaultFilename, await toBase64(content)),
    openCart: async () => {
      const content = await call<string | null>('OpenCart');
      return content ? Uint8Array.from(atob(content), c => c.charCodeAt(0)) : null;
    },
  };
}
