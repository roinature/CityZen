/** Street furniture model downloads still in flight, so a town can wait for them before it is shown. */
const inFlight = new Set<Promise<unknown>>();

/**
 * Notes a furniture model download and returns it unchanged. The note is dropped when it settles.
 * Its own handlers run first, before anyone waiting through `whenFurnitureLoaded`, as they were added first.
 */
export function trackFurnitureLoad<T>(request: Promise<T>): Promise<T> {
  inFlight.add(request);
  const done = () => { inFlight.delete(request); };
  request.then(done, done);
  return request;
}

/** Resolves once every furniture model download started so far has arrived or failed. */
export async function whenFurnitureLoaded(): Promise<void> {
  while (inFlight.size) await Promise.allSettled([...inFlight]);
}
