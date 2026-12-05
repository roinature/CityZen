import juniperCourt from './explore/plans/juniper-court.json' with { type: 'json' };
import { readPascalBuilding } from './explore/PascalInterior.js';

export const JUNIPER_COURT_NAME = 'Juniper Court';
export const JUNIPER_COURT_MODEL = 'juniper-court';
export const JUNIPER_COURT_SCENE = juniperCourt;
export const JUNIPER_COURT_BUILDING = readPascalBuilding(JUNIPER_COURT_SCENE);
