import { getLocalScene, putLocalScene } from './pascalLocalStore.js';

export interface PascalConnection {
  origin: string;
  /** Durable identity even when the desktop editor listens on a different port. */
  key: string;
  /** The page to show in CityZen's editor frame; defaults to `${origin}/project/${id}`. */
  editorUrl?(id: string): string;
  openProject?(id: string): Promise<void>;
  onWindowClosed?(handler: () => void): () => void;
  /** The editor page answers the AI design assistant (see pascalAgentProtocol). */
  assistant?: boolean;
  request(id: string | undefined, body: string | undefined, signal: AbortSignal): Promise<Response>;
}

/** Web deployments can provide their own Pascal service at build time. */
export function browserPascalConnection(address: string): PascalConnection {
  const url = new URL(address);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('The building editor service is unavailable.');
  }
  const origin = url.origin;
  return {
    origin,
    key: origin,
    request(id, body, signal) {
      const path = id ? `/api/scenes/${encodeURIComponent(id)}` : '/api/scenes';
      return fetch(origin + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body,
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        cache: 'no-store',
      });
    },
  };
}

/** Marker the in-browser editor page carries, so a missing build is not mistaken for it. */
const LOCAL_EDITOR_MARKER = 'cityzen-pascal-embed';

/**
 * The web build's in-browser editor: Pascal's editor packages built as static
 * files under `pascal/` (see pascal-embed/), with projects in IndexedDB.
 */
export async function localPascalConnection(base: string): Promise<PascalConnection> {
  const page = new URL(`${base}pascal/index.html`, location.href);
  const probe = await fetch(page, { cache: 'no-store' }).catch(() => undefined);
  if (!probe?.ok || !(await probe.text()).includes(LOCAL_EDITOR_MARKER)) {
    throw new Error('The in-browser building editor is not built. Run `npm run pascal:build`.');
  }
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
  return {
    origin: location.origin,
    key: 'local-browser',
    assistant: true,
    editorUrl: id => `${page.href}?project=${encodeURIComponent(id)}`,
    async request(id, body, signal) {
      signal.throwIfAborted();
      if (body) {
        const { id: newId, name, graph } = JSON.parse(body) as { id: string; name: string; graph: never };
        await putLocalScene({ id: newId, name, graph, version: 1, updatedAt: Date.now() });
        return json(201, { id: newId, version: 1 });
      }
      const scene = id ? await getLocalScene(id) : undefined;
      return scene ? json(200, { version: scene.version, graph: scene.graph }) : json(404, { error: 'not_found' });
    },
  };
}
