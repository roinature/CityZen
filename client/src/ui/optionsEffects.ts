import type { GameOptions, OptionsChangeReason } from './OptionsPanel.js';

/** Full refreshes are explicit; ordinary controls touch only their own parts of the game. */
export function optionsEffects(reason?: OptionsChangeReason) {
  const changed = (...keys: (keyof GameOptions)[]) => !reason?.changedKeys || keys.some(key => reason.changedKeys!.includes(key));
  const culture = !!reason?.cultureChanged || changed('cultureId');
  return {
    culture,
    grid: changed('showGrid'), toasts: changed('showToasts'), streetLook: changed('streetLook'),
    traffic: culture || changed('showCars', 'maxCars'),
    look: culture || changed('cityStyle', 'skyline', 'crossings', 'trees'),
    trees: culture || changed('trees'), terrain: culture || changed('terrainRelief'),
    historicalSymbols: changed('historicalSymbols'),
    buildStyle: culture || changed('cityStyle'), camera: changed('cameraView'), dayCycle: changed('dayCycle'),
    headlights: changed('dayHeadlights'), cameraSpeed: changed('cameraSpeed'),
    money: changed('unlimitedMoney'), shadows: changed('shadowsEnabled'), post: changed('postEffects'), resolution: changed('adaptiveResolution'),
    sound: changed('soundEnabled', 'masterVolume', 'musicVolume', 'sfxVolume', 'ambienceVolume', 'musicEnabled', 'sfxEnabled', 'ambienceEnabled'),
  };
}
