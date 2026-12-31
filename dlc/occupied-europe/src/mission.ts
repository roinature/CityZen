/**
 * The partisan railway mission's rules, with no graphics or sound: guards who see and
 * hear, companions who follow, two trains, and checkpoints. The state is plain data, so
 * a checkpoint is a copy of it. Angles: (sin a, cos a) is the way something faces.
 */
import {
  BOUNDS, CAMP, CHARGE_CRATE, CHARGE_SPOT, FIRING_SPOT, LAMP, RAIL_Z, TRAIL,
  clearLine, inBush, moveBy, roadZ, type Point,
} from './map.js';

export type Stage = 'camp' | 'approach' | 'plant' | 'return' | 'trains' | 'escape' | 'done';
export type GuardMode = 'patrol' | 'search' | 'alert' | 'stunned' | 'down';
export type CompanionId = 'mira' | 'dovid';
export type TrainKind = 'passenger' | 'supply';

export interface Input {
  /** Movement relative to `yaw`, each -1..1. */
  forward: number; right: number;
  yaw: number;
  run: boolean; crouch: boolean; aim: boolean;
  /** E held. */
  use: boolean;
  /** Pressed this step. */
  fire: boolean; stone: boolean; command: boolean; reload: boolean;
}
export const IDLE: Input = {
  forward: 0, right: 0, yaw: Math.PI, run: false, crouch: false, aim: false,
  use: false, fire: false, stone: false, command: false, reload: false,
};

export interface Guard extends Point {
  id: number; yaw: number; mode: GuardMode;
  path: Point[]; leg: number; pause: number;
  /** 0 unaware, 0.4 suspicious, 1 certain. */
  awareness: number;
  /** Where they last saw or heard something. */
  goal: Point | null;
  timer: number; cooldown: number; lostFor: number; moving: number; bodyFound: boolean;
}
export interface Companion extends Point {
  id: CompanionId; yaw: number; crouch: boolean; moving: number;
  /** Seconds left to reach them once hit; null while on their feet. */
  downFor: number | null;
}
export interface Train { kind: TrainKind; front: number; length: number; speed: number; derailed: boolean }

export interface MissionState {
  time: number; stage: Stage; rng: number;
  player: Point & { yaw: number; health: number; crouch: boolean; moving: number; hidden: boolean; unhurt: number;
    rounds: number; spare: number; reload: number; cooldown: number; stones: number };
  companions: Companion[];
  holding: boolean;
  /** Where the player has walked, newest last, for the others to follow. */
  crumbs: Point[];
  guards: Guard[];
  train: Train | null;
  trainClock: number;
  passengerGone: boolean;
  /** Progress of the held action, 0..1. */
  use: number; useKind: string | null; useSpent: boolean;
  charge: 'crate' | 'carried' | 'laid' | 'blown';
  failed: string | null;
}

export type MissionEvent =
  | { type: 'stage'; stage: Stage }
  | { type: 'say'; who: string; text: string }
  | { type: 'shot'; from: Point; to: Point; hostile: boolean }
  | { type: 'step'; loud: number }
  | { type: 'stone'; from: Point; to: Point }
  | { type: 'spotted' | 'explosion' | 'hurt' | 'empty' | 'reload' | 'takedown' | 'helped' | 'collected' | 'laid' }
  | { type: 'failed'; reason: string };

export interface Action { kind: 'help' | 'takedown' | 'collect' | 'plant' | 'detonate'; label: string; seconds: number; target?: number }

export const NAMES: Record<CompanionId, string> = { mira: 'Mira', dovid: 'Dovid' };
const MAGAZINE = 5;
const TRAIN_LENGTH: Record<TrainKind, number> = { passenger: 78, supply: 96 };
/** Off the western edge of the tile. */
const TRAIN_START = -390;
const HELP_SECONDS = 45;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);
export function turnBetween(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function makeGuard(id: number, path: Point[], yaw = 0): Guard {
  return { id, ...path[0], yaw, mode: 'patrol', path, leg: path.length > 1 ? 1 : 0, pause: 0, awareness: 0, goal: null,
    timer: 0, cooldown: 0, lostFor: 0, moving: 0, bodyFound: false };
}

export function newMission(): MissionState {
  const road = (x: number): Point => ({ x, z: roadZ(x) });
  return {
    time: 0, stage: 'camp', rng: 4711,
    player: { x: 0, z: 122, yaw: Math.PI, health: 100, crouch: false, moving: 0, hidden: false, unhurt: 0,
      rounds: MAGAZINE, spare: 10, reload: 0, cooldown: 0, stones: 4 },
    companions: [
      { id: 'mira', x: -3, z: 123, yaw: 1.2, crouch: false, moving: 0, downFor: null },
      { id: 'dovid', x: 2.5, z: 127.5, yaw: -2.4, crouch: false, moving: 0, downFor: null },
    ],
    holding: false, crumbs: [{ x: 0, z: 122 }],
    guards: [
      makeGuard(0, [road(-50), road(-25), road(0), road(25), road(50)]),
      makeGuard(1, [{ x: 18, z: -24 }, { x: -34, z: -20 }, { x: -38, z: -46 }, { x: 14, z: -48 }]),
      makeGuard(2, [{ x: -58, z: -86 }, { x: 4, z: -86 }]),
      makeGuard(3, [{ x: 60, z: -101 }, { x: -2, z: -101 }]),
      makeGuard(4, [{ x: 36, z: -83 }], -1.6),
    ],
    train: null, trainClock: 0, passengerGone: false,
    use: 0, useKind: null, useSpent: false, charge: 'crate', failed: null,
  };
}

export class Mission {
  state: MissionState;
  private checkpoint: MissionState;
  private events: MissionEvent[] = [];
  private stride = 0;

  constructor(state = newMission()) {
    this.state = state;
    this.checkpoint = structuredClone(state);
  }

  /** Everything that happened since last asked. */
  drain(): MissionEvent[] { const out = this.events; this.events = []; return out; }

  /** Back to the last checkpoint, with nobody on the alert and everybody well. */
  retry(): void {
    const s = this.state = structuredClone(this.checkpoint);
    s.player.health = 100;
    s.player.rounds = MAGAZINE;
    s.use = 0; s.useKind = null; s.useSpent = true;
    for (const c of s.companions) c.downFor = null;
    for (const g of s.guards) {
      if (g.mode === 'down') continue;
      g.awareness = 0; g.goal = null; g.mode = 'patrol'; g.timer = 0; g.cooldown = 0; g.lostFor = 0;
      if (dist(g, s.player) < 25) {
        const away = g.path.reduce((a, b) => dist(b, s.player) > dist(a, s.player) ? b : a);
        g.x = away.x; g.z = away.z;
      }
    }
    this.events = [{ type: 'stage', stage: s.stage }];
  }

  private random(): number {
    const s = this.state;
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
    return s.rng / 4294967296;
  }

  private say(who: string, text: string): void { this.events.push({ type: 'say', who, text }); }

  private advance(stage: Stage): void {
    this.state.stage = stage;
    this.checkpoint = structuredClone(this.state);
    this.events.push({ type: 'stage', stage });
  }

  private fail(reason: string): void {
    if (this.state.failed) return;
    this.state.failed = reason;
    this.events.push({ type: 'failed', reason });
  }

  /** What E would do here. */
  action(): Action | null {
    const s = this.state, p = s.player;
    const down = s.companions.findIndex(c => c.downFor !== null && dist(c, p) < 2.2);
    if (down >= 0) return { kind: 'help', label: `Help ${NAMES[s.companions[down].id]} up`, seconds: 2.5, target: down };
    const near = s.guards.find(g => (g.mode === 'patrol' || g.mode === 'search' || g.mode === 'stunned') && dist(g, p) < 1.9
      && Math.abs(turnBetween(g.yaw, facing(g, p))) > 1.7);
    if (near) return { kind: 'takedown', label: 'Take down the guard', seconds: 0.35, target: near.id };
    if (s.stage === 'camp' && dist(p, CHARGE_CRATE) < 2.6) return { kind: 'collect', label: 'Take the explosives', seconds: 0.6 };
    if (s.stage === 'plant' && dist(p, CHARGE_SPOT) < 2.6) return { kind: 'plant', label: 'Lay the charge', seconds: 5 };
    if (s.stage === 'trains' && dist(p, FIRING_SPOT) < 4) return { kind: 'detonate', label: 'Fire the charge', seconds: 0 };
    return null;
  }

  /** How strongly the most aware guard suspects something, 0..1, and which way they are. */
  threat(): { level: number; guard: Guard | null } {
    let guard: Guard | null = null;
    for (const g of this.state.guards) if (g.mode !== 'down' && g.awareness > (guard?.awareness ?? 0.02)) guard = g;
    return { level: guard?.awareness ?? 0, guard };
  }

  pursued(): boolean { return this.state.guards.some(g => g.mode === 'alert'); }

  objective(): { text: string; at: Point | null } {
    const s = this.state;
    const down = s.companions.find(c => c.downFor !== null);
    if (down) return { text: `${NAMES[down.id]} is hit. Reach them: ${Math.ceil(down.downFor!)} s`, at: down };
    switch (s.stage) {
      case 'camp': return { text: 'Take the explosives from the crate by the fire', at: CHARGE_CRATE };
      case 'approach': return { text: 'Cross the forest to the fallen trunk above the railway', at: FIRING_SPOT };
      case 'plant': return { text: 'Lay the charge on the track between patrols', at: CHARGE_SPOT };
      case 'return': return { text: 'Run the wire back to the fallen trunk', at: FIRING_SPOT };
      case 'trains': return s.passengerGone
        ? { text: 'Fire when the supply train is over the charge', at: CHARGE_SPOT }
        : { text: 'Wait for the supply train. Check before you fire', at: CHARGE_SPOT };
      case 'escape': return dist(s.player, CAMP) < 20 && this.pursued()
        ? { text: 'You are being followed. Lose them before entering camp', at: null }
        : { text: 'Get everyone back to camp', at: CAMP };
      default: return { text: 'Everyone is home', at: null };
    }
  }

  step(dt: number, input: Input): void {
    const s = this.state;
    if (s.failed || s.stage === 'done') return;
    s.time += dt;
    this.movePlayer(dt, input);
    this.useAction(dt, input);
    if (input.command) {
      s.holding = !s.holding;
      if (!s.holding) s.crumbs = [...this.wayBack(), { x: s.player.x, z: s.player.z }];
      this.say('You', s.holding ? 'Stay down. Wait here.' : 'With me.');
    }
    if (input.stone) this.throwStone(input.yaw);
    this.shoot(dt, input);
    this.moveCompanions(dt);
    for (const g of s.guards) this.moveGuard(g, dt);
    this.runTrains(dt);
    this.progress();
  }

  private movePlayer(dt: number, input: Input): void {
    const s = this.state, p = s.player;
    p.yaw = input.yaw;
    p.crouch = input.crouch;
    const size = Math.hypot(input.forward, input.right);
    const working = s.useKind !== null && s.use > 0;
    const speed = size && !working ? (input.crouch ? 1.7 : input.aim ? 1.8 : input.run ? 5.2 : 3) : 0;
    const from = { x: p.x, z: p.z };
    if (speed) {
      const f = input.forward / Math.max(1, size), r = input.right / Math.max(1, size);
      const fx = Math.sin(input.yaw), fz = Math.cos(input.yaw);
      moveBy(p, (fx * f - fz * r) * speed * dt, (fz * f + fx * r) * speed * dt);
    }
    p.moving = dist(from, p) / dt;
    p.hidden = p.crouch && inBush(p);
    p.unhurt += dt;
    if (p.unhurt > 7) p.health = Math.min(100, p.health + 9 * dt);
    const last = s.crumbs[s.crumbs.length - 1];
    if (!last || dist(last, p) > 0.7) {
      s.crumbs.push({ x: p.x, z: p.z });
      if (s.crumbs.length > 160) s.crumbs.shift();
    }
    this.stride += p.moving * dt;
    if (this.stride > (p.crouch ? 0.9 : input.run ? 1.7 : 1.2)) {
      this.stride = 0;
      const loud = p.crouch ? 1.8 : input.run ? 15 : 6;
      this.events.push({ type: 'step', loud: loud / 15 });
      this.noise(p, loud, 0.22);
    }
  }

  /** Something audible at `at`: guards within `radius` who don't already know go and look. */
  private noise(at: Point, radius: number, certainty: number): void {
    for (const g of this.state.guards) {
      if (g.mode === 'down' || g.mode === 'alert' || g.mode === 'stunned' || dist(g, at) > radius) continue;
      g.awareness = Math.min(0.95, g.awareness + certainty);
      if (g.awareness >= 0.4) this.investigate(g, at);
    }
  }

  private investigate(g: Guard, at: Point, seconds = 11): void {
    g.mode = 'search'; g.goal = { x: at.x, z: at.z }; g.timer = seconds;
  }

  private useAction(dt: number, input: Input): void {
    const s = this.state, action = this.action();
    if (!input.use) { s.use = 0; s.useKind = null; s.useSpent = false; return; }
    if (!action || s.useSpent) { s.use = 0; s.useKind = null; return; }
    if (s.useKind !== action.kind) { s.useKind = action.kind; s.use = 0; }
    s.use = action.seconds ? s.use + dt / action.seconds : 1;
    if (s.use < 1) return;
    s.use = 0; s.useKind = null; s.useSpent = true;
    switch (action.kind) {
      case 'help': {
        const c = s.companions[action.target!];
        c.downFor = null;
        this.events.push({ type: 'helped' });
        this.say(NAMES[c.id], 'I can walk. Go.');
        break;
      }
      case 'takedown': {
        const g = s.guards.find(other => other.id === action.target)!;
        g.mode = 'down'; g.awareness = 0; g.goal = null;
        this.events.push({ type: 'takedown' });
        this.noise(g, 5, 0.3);
        break;
      }
      case 'collect':
        s.charge = 'carried';
        this.events.push({ type: 'collected' });
        this.advance('approach');
        this.say('Mira', 'Patrol on the road, another in the trees past it. Stay low and we stay close.');
        break;
      case 'plant':
        s.charge = 'laid';
        this.events.push({ type: 'laid' });
        this.advance('return');
        this.say('You', 'Done. Back to the trunk.');
        break;
      case 'detonate': this.detonate(); break;
    }
  }

  private detonate(): void {
    const s = this.state, t = s.train;
    s.charge = 'blown';
    this.events.push({ type: 'explosion' });
    const reaches = t !== null && t.front > -6 && t.front - t.length < 6;
    if (t?.kind === 'passenger' && t.front > -45 && t.front - t.length < 30)
      return this.fail('That was a passenger train. There were civilians aboard.');
    if (!reaches) return this.fail('The charge went off with no supply train over it.');
    t!.derailed = true;
    for (const g of s.guards) {
      if (g.mode === 'down') continue;
      if (dist(g, CHARGE_SPOT) < 45) { g.mode = 'stunned'; g.timer = 5 + this.random() * 2; }
      // The guard in the woods runs for the burning wagons, not across the only way out.
      else if (dist(g, CHARGE_SPOT) < 80) this.investigate(g, { x: 34, z: -84 }, 30);
      else this.investigate(g, CHARGE_SPOT, 16);
      g.awareness = 0.45;
    }
    // Soldiers from along the line work south through the trees, towards the trail.
    const sweeps = [[-82, -30, -22], [82, 34, 20], [-70, -8, 4], [72, 12, -10]];
    sweeps.forEach(([start, middle, end], i) => {
      const g = makeGuard(10 + i, [{ x: start, z: -82 }, { x: middle, z: -38 }, { x: end, z: 4 }, { x: end * 1.6, z: 36 }]);
      g.pause = 12 + i * 4; g.awareness = 0.3;
      s.guards.push(g);
    });
    s.holding = false;
    s.crumbs = [{ x: s.player.x, z: s.player.z }];
    this.advance('escape');
    this.say('Dovid', 'It is off the rails! Go, go. Back to the trail!');
  }

  private throwStone(yaw: number): void {
    const s = this.state, p = s.player;
    if (p.stones <= 0) return;
    p.stones--;
    const to = { x: p.x + Math.sin(yaw) * 17, z: p.z + Math.cos(yaw) * 17 };
    this.events.push({ type: 'stone', from: { x: p.x, z: p.z }, to });
    this.noise(to, 20, 0.45);
  }

  private shoot(dt: number, input: Input): void {
    const s = this.state, p = s.player;
    p.cooldown = Math.max(0, p.cooldown - dt);
    if (p.reload > 0) {
      p.reload -= dt;
      if (p.reload <= 0) {
        const take = Math.min(MAGAZINE - p.rounds, p.spare);
        p.rounds += take; p.spare -= take; p.reload = 0;
      }
      return;
    }
    if (input.reload && p.rounds < MAGAZINE && p.spare > 0) { p.reload = 2.4; this.events.push({ type: 'reload' }); return; }
    if (!input.fire || p.cooldown > 0) return;
    if (p.rounds <= 0) {
      this.events.push({ type: 'empty' });
      if (p.spare > 0) { p.reload = 2.4; this.events.push({ type: 'reload' }); }
      return;
    }
    p.rounds--; p.cooldown = 1.15;
    const yaw = input.yaw + (this.random() - 0.5) * (input.aim ? 0.008 : 0.13);
    let hit: Guard | null = null, reach = 75;
    for (const g of s.guards) {
      if (g.mode === 'down') continue;
      const d = dist(g, p), off = turnBetween(yaw, facing(p, g));
      if (d < reach && Math.abs(off) < 1 && Math.abs(Math.sin(off)) * d < 0.5 && clearLine(p, g)) { hit = g; reach = d; }
    }
    const to = { x: p.x + Math.sin(yaw) * reach, z: p.z + Math.cos(yaw) * reach };
    if (hit) { hit.mode = 'down'; hit.awareness = 0; hit.goal = null; }
    this.events.push({ type: 'shot', from: { x: p.x, z: p.z }, to, hostile: false });
    this.noise(p, 75, 0.7);
  }

  /** From where the others are waiting to the player, by the way the player walked. */
  private wayBack(): Point[] {
    const s = this.state, lead = s.companions[0];
    let nearest = 0;
    s.crumbs.forEach((c, i) => { if (dist(c, lead) < dist(s.crumbs[nearest], lead)) nearest = i; });
    return s.crumbs.slice(nearest);
  }

  private moveCompanions(dt: number): void {
    const s = this.state, p = s.player;
    s.companions.forEach((c, i) => {
      if (c.downFor !== null) {
        c.moving = 0; c.crouch = true; c.downFor -= dt;
        if (c.downFor <= 0) this.fail(`${NAMES[c.id]} was left behind.`);
        return;
      }
      c.crouch = s.stage !== 'camp' && (p.crouch || s.holding);
      const from = { x: c.x, z: c.z }, gap = 2.4 + i * 2;
      if (!s.holding && s.stage !== 'camp' && dist(c, p) > gap) {
        // The newest crumb in reach without a tree in between; the oldest one near them otherwise.
        let goal: Point = p;
        if (dist(c, p) > 6 || !clearLine(c, p)) {
          goal = s.crumbs[0] ?? p;
          let best = Infinity, index = 0;
          s.crumbs.forEach((crumb, k) => { const d = dist(crumb, c); if (d <= best) { best = d; index = k; } });
          goal = s.crumbs[Math.min(s.crumbs.length - 1, index + 2)] ?? p;
        }
        const d = dist(c, goal) || 1, far = dist(c, p);
        const speed = Math.min(far > 9 ? 5.6 : far > gap + 1.5 ? 5.3 : c.crouch ? 1.8 : 3.1, d / dt);
        moveBy(c, (goal.x - c.x) / d * speed * dt, (goal.z - c.z) / d * speed * dt, 0.3);
        c.yaw = facing(from, goal);
      }
      c.moving = dist(from, c) / dt;
    });
  }

  /** How fast a guard becomes sure of someone they might see: 0 when they can't. */
  private sight(g: Guard, at: Point, crouch: boolean, moving: number, player: boolean): number {
    const d = dist(g, at);
    let range = 27;
    if (crouch) range *= 0.55;
    if (moving > 4) range *= 1.3;
    if (crouch && inBush(at)) range *= 0.3;
    if (dist(at, LAMP) < 13) range *= 1.5;
    if (g.mode === 'alert') range = Math.max(range * 1.5, 15);
    // The others keep to what cover there is; they are only easy to see once a search is on.
    if (!player && g.mode !== 'alert') range *= 0.5;
    if (d > range) return 0;
    const off = Math.abs(turnBetween(g.yaw, facing(g, at)));
    if (off > (g.mode === 'alert' ? 1.5 : 0.95) || !clearLine(g, at)) return 0;
    return 0.35 + 2.4 * (1 - d / range) ** 1.5;
  }

  private moveGuard(g: Guard, dt: number): void {
    const s = this.state;
    if (g.mode === 'down') { g.moving = 0; return; }
    if (g.mode === 'stunned') {
      g.moving = 0; g.timer -= dt;
      if (g.timer <= 0) this.investigate(g, CHARGE_SPOT, 10);
      return;
    }
    g.cooldown = Math.max(0, g.cooldown - dt);

    let seen: { at: Point; rate: number; who: number } | null = null;
    const look = (at: Point, rate: number, who: number) => { if (rate > (seen?.rate ?? 0)) seen = { at, rate, who }; };
    look(s.player, this.sight(g, s.player, s.player.crouch, s.player.moving, true), -1);
    s.companions.forEach((c, i) => { if (c.downFor === null) look(c, this.sight(g, c, c.crouch, c.moving, false), i); });
    const target = seen as { at: Point; rate: number; who: number } | null;

    if (target) {
      g.lostFor = 0;
      g.awareness = Math.min(1, g.awareness + target.rate * dt);
      if (g.awareness >= 1 && g.mode !== 'alert') {
        g.mode = 'alert'; g.cooldown = 1.1;
        this.events.push({ type: 'spotted' });
        for (const other of s.guards) if (other !== g && dist(other, g) < 40 && (other.mode === 'patrol' || other.mode === 'search')) {
          other.awareness = Math.max(other.awareness, 0.7);
          this.investigate(other, target.at, 14);
        }
      } else if (g.awareness >= 0.4 && g.mode === 'patrol') this.investigate(g, target.at);
      if (g.mode !== 'patrol') g.goal = { x: target.at.x, z: target.at.z };
    } else {
      g.lostFor += dt;
      if (g.mode === 'patrol') g.awareness = Math.max(0, g.awareness - 0.16 * dt);
      for (const body of s.guards) if (body.mode === 'down' && !body.bodyFound && dist(body, g) < 11
        && Math.abs(turnBetween(g.yaw, facing(g, body))) < 1 && clearLine(g, body)) {
        body.bodyFound = true; g.awareness = 0.75; this.investigate(g, body, 18);
      }
    }

    if (g.mode === 'alert') {
      const goal = g.goal ?? s.player, d = dist(g, goal);
      if (target) {
        g.yaw = facing(g, target.at);
        if (d > 13) this.walk(g, goal, 3.7, dt); else g.moving = 0;
        if (g.cooldown <= 0 && d < 38) this.guardFires(g, target.at, target.who, d);
      } else {
        if (d > 1.5) this.walk(g, goal, 3.7, dt); else g.moving = 0;
        if (g.lostFor > 5) { g.awareness = 0.7; this.investigate(g, goal, 13); }
      }
      return;
    }
    if (g.mode === 'search') {
      if (g.goal && dist(g, g.goal) > 1.8) {
        this.walk(g, g.goal, 2.3, dt);
        g.timer -= dt * 0.35;
      } else {
        g.moving = 0; g.timer -= dt;
        g.yaw += Math.sin(s.time * 0.9 + g.id) * 1.3 * dt;
      }
      if (g.timer <= 0) { g.mode = 'patrol'; g.goal = null; g.awareness = 0.2; }
      return;
    }
    if (g.pause > 0) {
      g.pause -= dt; g.moving = 0;
      g.yaw += Math.sin(s.time * 0.8 + g.id * 2) * 0.5 * dt;
      return;
    }
    const next = g.path[g.leg];
    if (dist(g, next) < 1.6) {
      g.moving = 0;
      if (g.path.length > 1) {
        // There and back along an open path; round and round a closed one.
        if (g.leg === g.path.length - 1 && g.id !== 1) { g.path = [...g.path].reverse(); g.leg = 1; }
        else g.leg = (g.leg + 1) % g.path.length;
        g.pause = 1.5 + this.random() * 2;
      } else g.pause = 3;
      return;
    }
    this.walk(g, next, g.id >= 10 ? 2.1 : 1.35, dt);
  }

  private walk(g: Guard, to: Point, speed: number, dt: number): void {
    const from = { x: g.x, z: g.z }, d = dist(g, to) || 1;
    g.yaw += Math.max(-4 * dt, Math.min(4 * dt, turnBetween(g.yaw, facing(g, to))));
    moveBy(g, (to.x - g.x) / d * speed * dt, (to.z - g.z) / d * speed * dt);
    g.moving = dist(from, g) / dt;
  }

  private guardFires(g: Guard, at: Point, who: number, d: number): void {
    const s = this.state;
    g.cooldown = 1.7 + this.random() * 0.8;
    const crouch = who < 0 ? s.player.crouch : s.companions[who].crouch;
    const moving = who < 0 ? s.player.moving : s.companions[who].moving;
    let chance = 0.75 - d * 0.015;
    if (crouch) chance *= 0.7;
    if (moving > 4) chance *= 0.55;
    if (who >= 0) chance *= 0.45;
    const hit = this.random() < chance, miss = hit ? 0 : 1.5;
    this.events.push({ type: 'shot', from: { x: g.x, z: g.z }, to: { x: at.x + miss, z: at.z + miss }, hostile: true });
    if (!hit) return;
    if (who < 0) {
      s.player.health -= 30; s.player.unhurt = 0;
      this.events.push({ type: 'hurt' });
      if (s.player.health <= 0) this.fail('You were shot.');
    } else {
      s.companions[who].downFor = HELP_SECONDS;
      this.say(NAMES[s.companions[who].id], 'I am hit!');
    }
  }

  private runTrains(dt: number): void {
    const s = this.state;
    if (s.stage === 'trains') {
      const before = s.trainClock;
      s.trainClock += dt;
      const at = (t: number) => before < t && s.trainClock >= t;
      if (at(4)) {
        s.train = { kind: 'passenger', front: TRAIN_START, length: TRAIN_LENGTH.passenger, speed: 22, derailed: false };
        this.say('Dovid', 'Train. From the west.');
      }
      if (at(15)) this.say('Mira', 'Lit windows. Look, that is a passenger train. Hold your fire!');
      if (at(30)) {
        s.train = { kind: 'supply', front: TRAIN_START, length: TRAIN_LENGTH.supply, speed: 16, derailed: false };
        this.say('Mira', 'Another. No lit carriages, only wagons. That is the supply train.');
      }
      if (at(49)) this.say('Dovid', 'Wait until the engine is on the charge.');
    }
    const t = s.train;
    if (!t) return;
    t.front += t.speed * dt;
    if (t.derailed) t.speed = Math.max(0, t.speed - 9 * dt);
    const p = s.player;
    if (Math.abs(p.z - RAIL_Z) < 1.9 && p.x < t.front && p.x > t.front - t.length && t.speed > 1) this.fail('You were on the track when the train came.');
    if (t.front - t.length > 0 && !t.derailed) {
      if (t.kind === 'passenger') s.passengerGone = true;
      else if (t.front - t.length > 8) this.fail('The supply train got through.');
    }
    if (t.front - t.length > 390) s.train = null;
  }

  private progress(): void {
    const s = this.state, p = s.player;
    if (s.stage === 'approach' && dist(p, FIRING_SPOT) < 6) {
      this.advance('plant');
      this.say('Mira', 'Two guards walk the line. Tell us to wait here, then go when they turn.');
    } else if (s.stage === 'return' && dist(p, FIRING_SPOT) < 4) {
      this.advance('trains');
      this.say('Dovid', 'The wire is good. Now we wait.');
    } else if (s.stage === 'escape' && dist(p, CAMP) < 15 && !this.pursued()
      && s.companions.every(c => c.downFor === null && dist(c, p) < 16)) {
      this.advance('done');
    }
  }
}

/** The trail from the railway home, for the map marker and the tests. */
export const WAY_HOME: readonly Point[] = [...TRAIL].reverse();
export const MAP_BOUNDS = BOUNDS;
