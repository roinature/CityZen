/// <reference lib="webworker" />
import { planMaintenance, type CityState, type MaintenanceOptions } from '@cityzen/shared';

/** Plans Auto maintain off the page's thread, so the game keeps drawing while a town is looked at. */
self.onmessage = (event: MessageEvent<{ id: number; city: CityState; options: MaintenanceOptions }>) => {
  const { id, city, options } = event.data;
  try {
    self.postMessage({ id, plan: planMaintenance(city, options) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
