/// <reference lib="webworker" />
import { setCurrencySymbol, type CityState } from '@cityzen/shared';
import { financeSnapshot, financeQuote, type FinanceRequest } from './financeCalculation.js';

let state: CityState | null = null;
self.onmessage = (event: MessageEvent<FinanceRequest>) => {
  const request = event.data;
  try {
    setCurrencySymbol(request.currency);
    if (request.kind === 'snapshot') state = request.state;
    if (!state) throw new Error('Open a town before requesting a quote');
    self.postMessage({
      id: request.id,
      ...(request.kind === 'snapshot' ? { snapshot: financeSnapshot(state) } : {}),
      quote: financeQuote(state, request.amount, request.termDays),
    });
  } catch (error) {
    self.postMessage({ id: request.id, error: String(error) });
  }
};
