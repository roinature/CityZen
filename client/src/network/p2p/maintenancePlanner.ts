import { planMaintenance, type CityState, type MaintenanceOptions, type MaintenancePlan } from '@cityzen/shared';

/**
 * Makes an Auto maintain plan for a town as it is now, away from the page's thread where it can,
 * and calls back with it (null if planning failed). Without a worker it calls back at once.
 */
export interface MaintenancePlanner {
  plan(city: CityState, options: MaintenanceOptions, done: (plan: MaintenancePlan | null) => void): void;
  dispose(): void;
}

function planInPlace(city: CityState, options: MaintenanceOptions): MaintenancePlan | null {
  try {
    return planMaintenance(city, options);
  } catch (error) {
    console.warn('[AutoMaintain] planning failed', error);
    return null;
  }
}

/** Plans in a Web Worker; where there is none (tests, old browsers) plans in place. */
export function createMaintenancePlanner(): MaintenancePlanner {
  let worker: Worker | null = null;
  try {
    if (typeof Worker !== 'undefined') {
      worker = new Worker(new URL('./maintenanceWorker.ts', import.meta.url), { type: 'module' });
    }
  } catch {
    worker = null;
  }
  if (!worker) {
    return { plan: (city, options, done) => done(planInPlace(city, options)), dispose() {} };
  }

  const pending = new Map<number, (plan: MaintenancePlan | null) => void>();
  let nextId = 0;
  const failAll = () => {
    const waiting = [...pending.values()];
    pending.clear();
    for (const done of waiting) done(null);
  };
  worker.onmessage = (event: MessageEvent<{ id: number; plan?: MaintenancePlan; error?: string }>) => {
    const { id, plan, error } = event.data;
    const done = pending.get(id);
    pending.delete(id);
    if (error) console.warn('[AutoMaintain] planning failed', error);
    done?.(plan ?? null);
  };
  worker.onerror = event => {
    console.warn('[AutoMaintain] planning worker failed', event.message);
    failAll();
  };

  return {
    plan(city, options, done) {
      const id = nextId++;
      pending.set(id, done);
      // Water suppliers carry a function the worker can't receive, and the planner doesn't use.
      const waterSuppliers = options.waterSuppliers?.map(({ pipesTo: _, ...rest }) => rest);
      try {
        worker!.postMessage({ id, city, options: { ...options, waterSuppliers } });
      } catch (error) {
        pending.delete(id);
        console.warn('[AutoMaintain] could not hand the town to the worker', error);
        done(planInPlace(city, options));
      }
    },
    dispose() {
      worker?.terminate();
      worker = null;
      failAll();
    },
  };
}
