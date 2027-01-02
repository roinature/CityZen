import type { TouchIcon } from '../../ui/touchIcons.js';
import type { ExploreInput, ExploreKind } from './types.js';

/** Controls held for as long as the button is down. */
export type HeldControl = 'forward' | 'back' | 'action' | 'shift' | 'fire' | 'dive' | 'wheelie' | 'stoppie' | 'throttleUp' | 'throttleDown';
/** Controls that act once per tap. */
export type TapControl = 'use' | 'door' | 'garage' | 'crouch' | 'greet' | 'stroke' | 'reload' | 'sights' | 'autoAim' | 'laser';

export interface TouchAction {
  control: HeldControl | TapControl;
  label: string;
  icon: TouchIcon;
}

/** The dial under the right thumb: a large middle, up to three parts round it, up to four round those. */
export interface TouchLayout {
  primary: TouchAction | null;
  inner: TouchAction[];
  outer: TouchAction[];
}

export interface TouchContext {
  kind: ExploreKind;
  /** A firearm in hand. */
  gun?: boolean;
  /** On the jetpack. */
  jet?: boolean;
  /** Falling or gliding: the parachute still packed, or open. */
  parachute?: 'packed' | 'open' | null;
  /** At the wheel of the fire engine inside its station. */
  bay?: boolean;
  bicycle?: boolean;
  sportbike?: boolean;
  /** The vehicle carries a weapon. */
  vehicleArmed?: boolean;
}

const act = (control: TouchAction['control'], label: string, icon: TouchIcon): TouchAction => ({ control, label, icon });

/** Whether the prompt asks for a key ("F: open door"). */
const asksFor = (prompt: string, key: string): boolean => prompt.split(' · ').some(part => part.startsWith(`${key}: `));

/** The controls the prompt is asking for, whose buttons light up. */
export function promptedControls(prompt: string): Set<TouchAction['control']> {
  const on = new Set<TouchAction['control']>();
  if (asksFor(prompt, 'E') || /\bE (?:to )?get out\b/.test(prompt)) on.add('use');
  if (asksFor(prompt, 'F')) on.add('door');
  if (asksFor(prompt, 'O')) on.add('garage');
  if (asksFor(prompt, 'Space')) on.add('action');
  return on;
}

export function touchLayout(c: TouchContext): TouchLayout {
  switch (c.kind) {
    case 'walk': {
      if (c.bay) return {
        primary: act('forward', 'Gas', 'gas'),
        inner: [act('back', 'Reverse', 'brake'), act('action', 'Stop', 'stop'), act('use', 'Climb out', 'exit')],
        outer: [act('garage', 'Bay door', 'garage')],
      };
      if (c.parachute) return { primary: c.parachute === 'packed' ? act('action', 'Open', 'chute') : null, inner: [], outer: [] };
      if (c.jet) return {
        primary: act('action', 'Up', 'up'),
        inner: [act('shift', 'Down', 'down'), ...(c.gun ? [act('fire', 'Fire', 'fire')] : [])],
        outer: [],
      };
      // Going in and opening doors are offered as they come up (touchOffers); a run is the stick pulled past its ring.
      return c.gun ? {
        primary: act('fire', 'Fire', 'fire'),
        inner: [act('sights', 'Aim', 'aim'), act('action', 'Jump', 'jump'), act('reload', 'Reload', 'reload')],
        outer: [act('crouch', 'Crouch', 'crouch'), act('autoAim', 'Auto-aim', 'lock'), act('laser', 'Laser', 'laser')],
      } : {
        primary: act('fire', 'Punch', 'punch'),
        inner: [act('crouch', 'Crouch', 'crouch'), act('action', 'Jump', 'jump'), act('greet', 'Wave', 'wave')],
        outer: [],
      };
    }
    case 'drive': {
      const tricks = [act('wheelie', 'Wheelie', 'wheelie'), act('stoppie', 'Stoppie', 'stoppie')];
      return {
        primary: act('forward', c.bicycle ? 'Pedal' : 'Gas', 'gas'),
        inner: [act('back', 'Brake', 'brake'), c.bicycle ? act('action', 'Hop', 'jump') : act('action', 'Drift', 'handbrake'), act('use', c.bicycle || c.sportbike ? 'Get off' : 'Get out', 'exit')],
        outer: c.bicycle ? [act('shift', 'Sprint', 'run'), ...tricks]
          : c.sportbike ? [act('shift', 'Tuck', 'run'), ...tricks]
            : c.vehicleArmed ? [act('fire', 'Fire', 'fire'), act('sights', 'Aim', 'aim')] : [],
      };
    }
    case 'horse': return {
      primary: act('shift', 'Gallop', 'gallop'), inner: [act('action', 'Jump', 'jump'), act('use', 'Get down', 'exit')], outer: [],
    };
    case 'fly': return { primary: act('action', 'Up', 'up'), inner: [act('shift', 'Down', 'down')], outer: [] };
    case 'plane': return {
      primary: act('throttleUp', 'Thrust +', 'up'),
      inner: [act('throttleDown', 'Thrust −', 'down'), act('use', 'Exit', 'exit')], outer: [],
    };
    case 'boat': return {
      primary: act('forward', 'Gas', 'gas'), inner: [act('back', 'Reverse', 'brake'), act('action', 'Stop', 'stop')], outer: [],
    };
    case 'swim': return {
      primary: act('action', 'Surface', 'up'),
      inner: [act('dive', 'Dive', 'down'), act('shift', 'Sprint', 'run'), act('stroke', 'Stroke', 'stroke')], outer: [],
    };
    case 'ride': case 'train': return {
      primary: act('action', 'Hop', 'hop'), inner: [act('use', 'Get off', 'exit')], outer: [],
    };
  }
}

const OFFERS: ReadonlyArray<[key: string, control: TapControl, icon: TouchIcon]> = [['E', 'use', 'enter'], ['F', 'door', 'door'], ['O', 'garage', 'garage']];

/** What the prompt offers that the dial has no part for: a button each, named as the prompt names it. */
export function touchOffers(prompt: string, { primary, inner, outer }: TouchLayout): TouchAction[] {
  const dial = new Set([primary, ...inner, ...outer].map(action => action?.control));
  return OFFERS.flatMap(([key, control, icon]) => {
    const part = prompt.split(' · ').find(p => p.startsWith(`${key}: `));
    return part && !dial.has(control) ? [act(control, sentence(part.slice(3)), icon)] : [];
  });
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Whether the trip is steered at all; a passenger only looks round. */
export const hasStick = (kind: ExploreKind): boolean => kind !== 'ride' && kind !== 'train';

/** Parts of a prompt that only name keys: the buttons on screen say the same. */
const KEY_TALK = /^(?:\?|V camera|W\b|A\/D|↓|↑|Shift\b|Z\/F|C dive|X stroke|Q fire|Esc exit|Space (?:up|surface)|RMB|LMB)/;

/** A keyboard prompt as a touch screen should read it: without the keys, or what has a button of its own (`offers`). */
export function touchPrompt(prompt: string, offers: readonly TouchAction[] = []): string {
  return prompt.split(' · ')
    .filter(part => !KEY_TALK.test(part) && !offers.some(offer => offer.label === sentence(part.slice(3))))
    .map(part => {
      const text = part
        .replace(/^(?:[EFO]|Space): /, '')
        .replace(/\bor E to get out\b/, 'or get out')
        .replace(/^E (?:get out)$/, 'get out')
        .replace(/^E at (?:the )?(.+) to (.+)$/, '$2 at the $1')
        .replace(/^Esc to /, 'tap ✕ to ');
      return sentence(text);
    })
    .join(' · ');
}

/** The stick's place: left and ahead positive, each -1..1. `far`: pulled well past its ring. */
export interface StickState { left: number; ahead: number; far: boolean }

const DEAD = 0.14;
/** How far off centre the stick counts as a key held down, for what only knows on and off. */
const PRESSED = 0.35;
/** Past this many radii the thumb asks for a run. */
export const STICK_FAR = 1.25;

/** Reads the stick from the thumb's offset in radii of its ring, x to the right and y up. */
export function readStick(x: number, y: number): StickState {
  const pull = Math.hypot(x, y);
  if (pull < DEAD) return { left: 0, ahead: 0, far: false };
  const size = Math.min(1, (pull - DEAD) / (1 - DEAD));
  return { left: -x / pull * size || 0, ahead: y / pull * size || 0, far: pull > STICK_FAR };
}

/** Whether pulling the stick past its ring is a run. */
export const stickRuns = (kind: ExploreKind): boolean => kind === 'walk' || kind === 'swim' || kind === 'horse';

type StickInput = Pick<ExploreInput, 'forward' | 'back' | 'left' | 'right' | 'shift' | 'steer' | 'ahead'>;

/** What the stick adds to the held controls. A pedal pressed on the right takes over from its fore and aft. */
export function stickInput(stick: StickState, kind: ExploreKind, pedal: boolean, airborne: boolean): StickInput {
  const { left, far } = stick;
  const ahead = pedal ? 0 : stick.ahead;
  const input: StickInput = {
    forward: ahead > PRESSED, back: ahead < -PRESSED, left: left > PRESSED, right: left < -PRESSED,
    // Up in the air Shift goes down instead, so the stick leaves it alone.
    shift: far && !airborne && stickRuns(kind),
  };
  if (left || ahead) {
    // Gentler about the middle for steering; on foot the angle has to stay true.
    input.steer = kind === 'walk' ? left : Math.sign(left) * Math.abs(left) ** 1.5;
    input.ahead = ahead;
  }
  return input;
}
