import {
  calculateTaxBreakdown, calculateExpenseBreakdown, calculateLaborStats, calculateLoanPayments,
  calculateCreditRating, getEffectiveTaxRates, getOutstandingDebt, getAvailableCredit, waterImportCost,
  quoteLoan, validateLoanRequest, LOAN_TERMS,
  type CityState,
} from '@cityzen/shared';

/** The view needs totals and short lists, not another copy of the town's grid. */
export function financeSnapshot(state: CityState) {
  const res = state.resources;
  return {
    cityId: state.id, name: state.name, money: res.money, population: res.population,
    claimed: res.claimedMilestones ?? [], loans: res.loans ?? [], commuting: res.commuting ?? [],
    taxes: calculateTaxBreakdown(state), expenses: calculateExpenseBreakdown(state), labor: calculateLaborStats(state),
    loanPayments: calculateLoanPayments(res), credit: calculateCreditRating(state), rates: getEffectiveTaxRates(res),
    taxRate: res.taxRate, debt: getOutstandingDebt(res), waterBought: waterImportCost(state),
    contractPenalties: res.utilityExports?.penalties ?? 0,
    exportIncome: (res.utilityExports?.income ?? 0) + (res.utilityExports?.penalties ?? 0),
    buyers: [...new Set((res.utilityExports?.deals ?? []).filter(d => d.income > 0).map(d => d.cityName))],
    sellers: (res.waterImports ?? []).map(i => i.cityName).join(', '),
    hasFarms: state.buildings.some(b => b.farm),
  };
}

export function financeQuote(state: CityState, amount: number, termDays: number) {
  const available = getAvailableCredit(state);
  const quotes = LOAN_TERMS.map(term => quoteLoan(amount, term.days, state)!);
  return {
    cityId: state.id, amount, termDays, available, loanCount: (state.resources.loans ?? []).length,
    terms: quotes.map(quote => ({ days: quote.termDays, rate: quote.interestRate })),
    quote: quotes.find(quote => quote.termDays === termDays) ?? null,
    check: validateLoanRequest(state, amount, termDays),
  };
}

export type FinanceSnapshot = ReturnType<typeof financeSnapshot>;
export type FinanceQuote = ReturnType<typeof financeQuote>;
export type FinanceRequest = { id: number; amount: number; termDays: number; currency: string } & ({ kind: 'snapshot'; state: CityState } | { kind: 'quote' });
export type FinanceReply = { id: number; snapshot?: FinanceSnapshot; quote?: FinanceQuote; error?: string };
