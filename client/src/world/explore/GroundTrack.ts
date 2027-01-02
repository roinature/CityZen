/** A horse's round shoe, or the two toes of an ox or a camel. */
export type HoofShape = 'hoof' | 'cloven';

/** What a vehicle presses into the ground; metres, ahead of and to the right of its middle. */
export interface GroundTrack {
  wheels: ReadonlyArray<{ ahead: number; right: number }>;
  width: number;
  /** Repeating track-shoe contacts, in metres in the vehicle frame. */
  treads?: ReadonlyArray<{ ahead: number; right: number; width: number; pitch: number }>;
  /** The animals that draw it, each at the middle of its feet. */
  team?: { shape: HoofShape; size: number; animals: ReadonlyArray<{ ahead: number; right: number }> };
}

const pair = (ahead: number, right: number) => [{ ahead, right: -right }, { ahead, right }];
export const CAR_TRACK: GroundTrack = { wheels: [...pair(-1.15, 0.74), ...pair(1.15, 0.74)], width: 0.24 };
/** Two wheels in line leave one track. */
const inLine = [{ ahead: -0.55, right: 0 }, { ahead: 0.55, right: 0 }];
export const MOTORCYCLE_TRACK: GroundTrack = { wheels: inLine, width: 0.15 };
export const BICYCLE_TRACK: GroundTrack = { wheels: inLine, width: 0.06 };
