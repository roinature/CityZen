import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { STUNT_TRACK_WIDTH, stuntEntryApron, trackFrameAt, type TrackFrame, type TrackPiece } from '../StuntTrack.js';
import { DRIVING_METRES_PER_CELL } from './CarDynamics.js';

/** Gravity, in cells/s². */
const GRAVITY = 9.81 / DRIVING_METRES_PER_CELL;
/** Tyre grip across the deck, as a share of how hard the deck presses on them. */
const SIDE_GRIP = 1.1;
/** Sideways steering speed across the deck, cells/s: a little at a crawl, more at speed. */
const STEER_BASE = 0.12;
const STEER_PER_SPEED = 0.2;
/**
 * Arcade downforce, cells/s² per (cell/s)²: enough that the crest of a climb
 * never throws a car off, while the top of a loop still asks for real speed.
 */
const DOWNFORCE = 1.5;
/** A deck tipped further than this (the sine of its lean) lets a car that has slid to its low rail tumble off. */
const TUMBLE_LEAN = 0.6;

/**
 * A car held to a stunt track: it follows the centreline at its speed, `offset`
 * across the deck, with its wheels on the deck however the deck turns, through
 * a loop or round a corkscrew. Gravity speeds it down and slows it up; the deck
 * only holds it while pressing on the wheels, so a car too slow for the top of
 * a loop drops off it, and one too fast for a crest flies.
 */
export class StuntRide {
  /** How fast it is sliding across the deck, cells/s. */
  private slide = 0;
  /** The frame it is at, kept up to date by `step`. */
  readonly frame: TrackFrame;
  /** Its velocity in the world when it left the track, cells/s (y in cells/s too). */
  readonly leaving = new THREE.Vector3();

  constructor(
    public piece: TrackPiece,
    /** Distance along the piece, cells. */
    public s: number,
    /** Distance right of the centreline, cells. */
    public offset: number,
    /** 1 when the car's nose points along the track, -1 when it rides it backwards. */
    readonly sign: 1 | -1,
  ) {
    this.frame = trackFrameAt(piece, s);
  }

  /** The way the nose points, in the world. */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.frame.t).multiplyScalar(this.sign);
  }

  /** Where the wheels touch: on the deck, `offset` across it. x and z in cells, y in world units. */
  contact(out = new THREE.Vector3()): THREE.Vector3 {
    const f = this.frame;
    return out.set(f.x + f.b.x * this.offset, f.y + f.b.y * this.offset * CELL_SIZE, f.z + f.b.z * this.offset);
  }

  /** Yaw the chase camera follows. */
  aim(): number {
    return this.frame.aim + (this.sign < 0 ? Math.PI : 0);
  }

  /**
   * Moves the car `h` seconds along at speed `v` (cells/s, along its nose),
   * steering across the deck with `steer` (-1 left to 1 right). Returns its new
   * speed, or null once it has left the track: off an open end, over a crest
   * or the top of a loop, or tumbled off a steep side; `leaving` then holds its velocity.
   */
  step(h: number, v: number, steer: number, halfWidth: number): number | null {
    const f = this.frame;
    // Gravity along the way it goes.
    v -= GRAVITY * f.t.y * this.sign * h;
    // How hard the deck presses on the wheels, per unit mass: the turn into it, the weight on it and the downforce.
    const press = v * v * (f.bend + DOWNFORCE) + GRAVITY * f.n.y;
    if (press < 0) return this.leave(v);
    // Weight across a leaning deck drags the car down it, against the grip of the tyres.
    const across = -GRAVITY * f.b.y, hold = SIDE_GRIP * press;
    if (Math.abs(across) > hold) this.slide += (across - Math.sign(across) * hold) * h;
    else this.slide *= Math.exp(-h * 8);
    const steerRate = STEER_BASE + STEER_PER_SPEED * Math.min(Math.abs(v), 2);
    this.offset += (steer * this.sign * steerRate + this.slide) * h;
    // The lips along the edges keep the wheels on, unless the deck leans so far the car topples over the low one.
    const limit = Math.max(0, STUNT_TRACK_WIDTH / 2 - halfWidth * 0.75);
    if (Math.abs(this.offset) > limit) {
      const down = Math.sign(this.offset) === Math.sign(across);
      if (down && Math.abs(f.b.y) > TUMBLE_LEAN && Math.abs(across) > hold) return this.leave(v);
      this.offset = Math.sign(this.offset) * limit;
      this.slide = 0;
    }
    this.s += v * this.sign * h;
    while (this.s > this.piece.length) {
      if (!this.piece.next) { this.s = this.piece.length; return this.leave(v); }
      this.s -= this.piece.length;
      this.piece = this.piece.next;
    }
    while (this.s < 0 && this.piece.prev) {
      this.piece = this.piece.prev;
      this.s += this.piece.length;
    }
    // Backed off the start of the track: past its lead-in, back on the road.
    const apron = stuntEntryApron(this.piece);
    if (this.s < -apron) { this.s = -apron; return this.leave(v); }
    trackFrameAt(this.piece, this.s, this.frame);
    return v;
  }

  private leave(v: number): null {
    trackFrameAt(this.piece, this.s, this.frame);
    this.leaving.copy(this.frame.t).multiplyScalar(v * this.sign).addScaledVector(this.frame.b, this.slide);
    return null;
  }
}
