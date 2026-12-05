export interface PascalConnection {
  origin: string;
  /** Durable identity even when the desktop editor listens on a different port. */
  key: string;
  openProject?(id: string): Promise<void>;
  onWindowClosed?(handler: () => void): () => void;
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
