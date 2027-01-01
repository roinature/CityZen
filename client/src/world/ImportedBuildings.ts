import { BuildingType } from '@cityzen/shared';
import { hasDockyardCrane, hasFreightPortAssets, loadDockyardCrane, loadFreightPortAssets } from './FreightPortAssets.js';
import { hasAirport, loadAirport } from './Airport.js';
import { hasNuclearPlant, loadNuclearPlant } from './NuclearPlant.js';
import { hasReichstag, loadReichstag } from './Reichstag.js';
import { hasWindTurbines, loadWindTurbines } from './WindTurbines.js';
import { hasGasStation, loadGasStation } from './GasStation.js';
import { hasPumpingStation, loadPumpingStation } from './PumpingStation.js';
import { hasPubgHelipad, loadPubgHelipad } from './explore/PubgHelicopter.js';
import { getActiveDLCBuildingModel, hasLoadedDLCBuildingModel, loadDLCBuildingModel } from './DLCBuildingModels.js';

/** Service buildings that replace or enhance their procedural models once their assets arrive. */
const IMPORTED: Partial<Record<BuildingType, { ready: () => boolean; load: () => Promise<void> }>> = {
  [BuildingType.WATERFRONT_PORT]: { ready: hasFreightPortAssets, load: loadFreightPortAssets },
  [BuildingType.TRANS_HARBOR]: { ready: hasDockyardCrane, load: loadDockyardCrane },
  [BuildingType.ENERGY_WIND_TURBINE]: { ready: hasWindTurbines, load: loadWindTurbines },
  [BuildingType.TRANS_AIRPORT]: { ready: hasAirport, load: loadAirport },
  [BuildingType.ENERGY_NUCLEAR_PLANT]: { ready: hasNuclearPlant, load: loadNuclearPlant },
  [BuildingType.WATER_PUMP_STATION]: { ready: hasPumpingStation, load: loadPumpingStation },
  [BuildingType.TOUR_REICHSTAG]: { ready: hasReichstag, load: loadReichstag },
  [BuildingType.GAS_STATION]: { ready: hasGasStation, load: loadGasStation },
  [BuildingType.FIRE_HELICOPTER]: { ready: hasPubgHelipad, load: loadPubgHelipad },
};
const FIRST_RETRY_MS = 2_000;
const LAST_RETRY_MS = 60_000;
const requests = new Map<BuildingType, Promise<void>>();

/** Whether all imported parts of a building are ready. */
export const isBuildingModelReady = (type: BuildingType, cultureId?: string): boolean => {
  if (getActiveDLCBuildingModel(type, cultureId)) return hasLoadedDLCBuildingModel(type, cultureId);
  return IMPORTED[type]?.ready() ?? true;
};

/** Fetch a building's imported model, retrying until it arrives. */
export function loadBuildingModel(type: BuildingType, cultureId?: string): Promise<void> {
  if (getActiveDLCBuildingModel(type, cultureId)) {
    return loadDLCBuildingModel(type, cultureId).then(() => undefined);
  }
  const model = IMPORTED[type];
  // Node-side tests do not fetch browser assets.
  if (!model || model.ready() || typeof window === 'undefined') return Promise.resolve();
  let request = requests.get(type);
  if (!request) {
    request = (async () => {
      for (let wait = FIRST_RETRY_MS; !model.ready(); wait = Math.min(wait * 2, LAST_RETRY_MS)) {
        try {
          await model.load();
        } catch (error) {
          console.warn(`Model for ${type} unavailable; trying again.`, error);
          await new Promise(resolve => setTimeout(resolve, wait));
        }
      }
    })();
    requests.set(type, request);
  }
  return request;
}
