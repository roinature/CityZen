import { isZone } from '../types/building.js';
import type { CityState } from '../types/city.js';
import {
  calculateNetIncome, calculatePopulationGrowth, calculateHappiness, calculateTaxBreakdown,
  evaluateMilestones, clamp,
} from './resources.js';
import { startQueuedConstruction } from './builders.js';
import { calculateDemand, processZoneGrowth } from './demand.js';
import { MAX_DEBT } from '../constants/economy.js';
import { applyLoanPayments } from './loans.js';
import { evaluateCityUtilities } from './utilities.js';
import { calculateUtilityExports, type CityTickContext } from './utilityExports.js';
import { waterImportCost } from './waterImports.js';
import { GAME_MS_PER_TICK, TICKS_PER_GAME_DAY, DAYS_PER_GAME_YEAR } from '../constants/simulation.js';

export function advanceClock(state: CityState): CityState {
  const speed = state.clock.speed;
  const gameTimeMs = state.clock.gameTimeMs + GAME_MS_PER_TICK * speed;
  const totalDays = Math.floor(gameTimeMs / (GAME_MS_PER_TICK * TICKS_PER_GAME_DAY));
  return {
    ...state,
    clock: {
      ...state.clock,
      gameTimeMs,
      gameDay: totalDays % DAYS_PER_GAME_YEAR,
      gameYear: Math.floor(totalDays / DAYS_PER_GAME_YEAR) + 1,
    },
  };
}

/**
 * Simulate one tick without advancing the clock.
 * Used by WorldTickEngine which owns the shared world clock.
 */
export function simulateCityTick(state: CityState, context?: CityTickContext): CityState {
  // If paused, skip simulation
  if (state.clock.speed === 0) {
    return { ...state, tick: state.tick + 1, updatedAt: Date.now() };
  }

  if (context?.waterImports) {
    state = { ...state, resources: { ...state.resources, waterImports: context.waterImports } };
  }

  if (context?.commuting) {
    state = { ...state, resources: { ...state.resources, commuting: context.commuting } };
  }

  // Update demand first
  const newDemand = calculateDemand(state);

  // Create a working copy with updated demand and shallow-copied buildings
  const working = {
    ...state,
    resources: { ...state.resources, demand: newDemand },
    buildings: state.buildings.map(b => {
      const copy = { ...b };
      if (copy.construction && !copy.construction.crewPending && !copy.construction.queued && copy.construction.end <= state.clock.gameTimeMs) {
        delete copy.construction;
        // A lot's wait for its next upgrade starts when this work ends.
        if (isZone(copy.type)) copy.developedAt = state.tick;
      }
      return copy;
    }),
  };

  // What the player placed gets the free building crews first; zones grow with what are left.
  startQueuedConstruction(working);

  // Process zone growth (mutates building copies in place)
  const growth = processZoneGrowth(working);
  if (growth.upgradedBuildings.length > 0) {
    working.resources = { ...working.resources, demand: calculateDemand(working) };
  }

  // Calculate resource changes based on updated state
  const utilityReport = evaluateCityUtilities(working);
  const taxes = calculateTaxBreakdown(working, utilityReport);
  const netIncome = calculateNetIncome(working, taxes.total);
  const popGrowth = calculatePopulationGrowth(working);
  const nextPopulation = Math.max(0, working.resources.population + popGrowth);
  const happiness = calculateHappiness(working);

  // Award one-time municipal charter grants when crossing population milestones
  const prevMilestones = working.resources.claimedMilestones ?? [];
  const milestoneEval = evaluateMilestones(nextPopulation, prevMilestones);
  const claimedMilestones = milestoneEval.newlyClaimed.length > 0
    ? [...prevMilestones, ...milestoneEval.newlyClaimed.map(m => m.id)]
    : prevMilestones;

  // Supply contracts sell spare power, water, sewage treatment and waste
  // collection to neighbouring towns across the map edge.
  const utilityExports = calculateUtilityExports(working, utilityReport, context?.neighbors ?? []);

  // Loan instalments come out after the regular budget. They can't push the
  // treasury past the debt floor; whatever can't be paid stays on the loan.
  const moneyAfterBudget = working.resources.money + netIncome + utilityExports.income - waterImportCost(working) + milestoneEval.totalGrant;
  const { loans, paid: loanPayments } = applyLoanPayments(
    working.resources.loans ?? [],
    moneyAfterBudget + MAX_DEBT,
  );

  return {
    ...working,
    resources: {
      ...working.resources,
      // Allow limited debt so a running deficit has consequences (see calculateBudgetPenalty)
      money: Math.max(-MAX_DEBT, Math.round((moneyAfterBudget - loanPayments) * 100) / 100),
      loans,
      claimedMilestones,
      population: nextPopulation,
      happiness: clamp(happiness, 0, 100),
      utilities: utilityReport.summary,
      utilityExports,
      farmShipments: taxes.farmShipments.length ? taxes.farmShipments : undefined,
    },
    tick: state.tick + 1,
    updatedAt: Date.now(),
  };
}

/**
 * Full tick: advance clock + simulate. Legacy entry point.
 */
export function simulateTick(state: CityState): CityState {
  return simulateCityTick(advanceClock(state));
}
