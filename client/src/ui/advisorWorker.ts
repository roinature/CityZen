/// <reference lib="webworker" />
import { setCurrencySymbol, type CityState } from '@cityzen/shared';
import type { DemandKind } from './demandAdvice.js';
import { advisorReport } from './advisorCalculation.js';
self.onmessage = (event: MessageEvent<{ id: number; city: CityState; zone?: DemandKind; currency: string }>) => {
  const { id, city, zone, currency } = event.data;
  try {
    setCurrencySymbol(currency);
    self.postMessage({ id, report: advisorReport(city, zone) });
  } catch (error) { self.postMessage({ id, error: String(error) }); }
};
