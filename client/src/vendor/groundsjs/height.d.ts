// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified for patterned wheel beds, boot treads and turbid pools.
import type { BufferAttribute, BufferGeometry } from 'three'

/** A point in the world XZ plane, in metres. */
export type XZPoint = readonly [x: number, z: number]

/** Width and depth of a rectangular ground area, in metres. */
export type XZSize = readonly [width: number, depth: number]

/** Height callback for the terrain below paths and areas. */
export type HeightFunction = (x: number, z: number) => number

/** Signed distance on XZ; negative values are inside the shape. */
export type SignedDistance = (x: number, z: number) => number

export interface GroundPathOptions {
  points: readonly XZPoint[]
  width?: number
  strength?: number
  /** Distance between the two wheel beds. */
  gauge?: number
  /** Individual wheel width in metres, independent of lane width. */
  rutWidth?: number
  /** Maximum cut in metres before strength and moisture. */
  rutDepth?: number
  /** Moulded tyre profile. Tractor defaults to 490 mm wide and 58 mm deep, car to 190 and 17 mm. */
  tread?: 'tractor' | 'car'
  /** Signed lateral offsets in metres, in pass order. Defaults to [0]. */
  passes?: readonly number[]
  /** Four means a pair of tyres at each end of the gauge. */
  wheels?: 2 | 4
  /** Maximum lateral drift and faster slip in metres. */
  wander?: number
  slip?: number
  /** Smaller values pass first. Equal values preserve input order. */
  order?: number
  wetness?: number
  /** How far below the surrounding ground the whole way sits, in metres. */
  sink?: number
  /** Width of the slope beside a sunken way, in metres. */
  bank?: number
}

/** A path may be supplied directly as a point list or as an options object. */
export type GroundPath = readonly XZPoint[] | GroundPathOptions

export interface GroundAreaOptions {
  points: readonly XZPoint[]
  lift?: number
  soft?: number
  ragged?: number
  reach?: number
  uneven?: number
}

export interface CreateGroundsOptions {
  walks?: readonly WalkingLine[]
  standing?: readonly StandingPlace[]
  paths?: readonly GroundPath[]
  areas?: readonly GroundAreaOptions[]
  /** Height of bumps and hollows from trodden use, in metres. */
  uneven?: number
  /** Height of the terrain below the paths and areas. */
  height?: HeightFunction
  seed?: number
  /** Optional softness from dry (0) to saturated (1) for explicit tyres. */
  soilMoisture?: (x:number,z:number)=>number
  wetness?: number
}

export interface GroundSample {
  /** Distance to the nearest path, normalized by half its width; large when no path is nearby. */
  distance: number
  /** Index of the nearest route, or -1 when there are no routes. */
  route: number
  /** Side of the nearest route, either -1 or 1. */
  side: -1 | 1
  /** Distance along the nearest route, in metres. */
  along: number
  /** Blended area coverage from 0 to 1. */
  area: number
  /** Height offset from the underlying height function, in metres. */
  lift: number
  /** Final height, in metres. */
  y: number
  density?: number
  directionX?: number
  directionZ?: number
  footprint?: number
  rut: number
  /** Retained tread pressure after overlapping passes, from zero to one. */
  lug: number
  ridge: number
  shoulder: number
  wet: number
  mask: number
}

export type GroundNormal = [x: number, y: number, z: number]

export interface ApplyGroundOptions {
  /** Set vertex Y to the final terrain height instead of adding the terrain lift to its original Y. */
  absolute?: boolean
  /** Optional four-component attribute receiving rut, ridge, wetness and mask per vertex. */
  attribute?: BufferAttribute
}

/** Continuous height field for paths and raised or lowered areas. Does not use a renderer or DOM. */
export interface Grounds {
  /** Samples the ground and writes all fields into `out` when supplied. */
  sample<T extends object = {}>(x: number, z: number, out?: T): T & GroundSample
  at(x: number, z: number): number
  normal(x: number, z: number, step?: number): GroundNormal
  /** Displaces geometry from its original vertex heights; repeated calls do not accumulate. */
  apply(geometry: BufferGeometry, options?: ApplyGroundOptions): BufferGeometry
}

/** Creates the continuous ground height function used by meshes and footing queries. */
export function createGrounds(options?: CreateGroundsOptions): SampledGrounds

export interface SampledGrounds extends Grounds {
  bake(options?: GroundBakeOptions): GroundGrid
  sample<T extends object = {}>(x:number,z:number,out?:T): T & Required<GroundSample>
}

export interface WalkingLine {
  points: readonly XZPoint[]
  /** Press a barred outsole, a recessed shank and a slipping toe into soft soil. */
  tread?: 'boot'
  stride?: number
  spacing?: number
  length?: number
  width?: number
  depth?: number
  /** Depth at full soil moisture in metres. */
  wetDepth?: number
  /** Outward rotation in radians, mirrored for each foot. */
  footAngle?: number
  wander?: number
  phase?: number
  strength?: number
}

export interface StandingPlace {
  position: XZPoint
  radius: number
  fade?: number
}

export interface BasinOptions {
  fill?: number
  /** Suspended silt in the rendered pool, 0 to 1. Leaves the water level unchanged. */
  turbidity?: number
  /** Bias partial fills towards the outlet in wheel hollows, 0 to 1. */
  rutBias?: number
  shoreline?: number
  minDepth?: number
  level?: (x:number, z:number, bottom:number, spill:number) => number
}

export interface GroundBakeOptions {
  size?: XZSize
  centre?: XZPoint
  resolution?: readonly [columns:number, rows:number]
  samples?: number
  puddles?: boolean | BasinOptions
}

export interface GroundHit { y:number; nx:number; ny:number; nz:number }
export interface GroundLevel {
  columns:number
  rows:number
  dx:number
  dz:number
  x0:number
  z0:number
  height:Float32Array
  wetness:Float32Array
  rut:Float32Array
  query<T extends object = {}>(x:number,z:number,out?:T):(T & GroundHit) | null
}
export interface GroundGrid extends GroundLevel {
  ridge:Float32Array
  shoulder:Float32Array
  mask:Float32Array
  area:Float32Array
  density:Float32Array
  footprint:Float32Array
  directionX:Float32Array
  directionZ:Float32Array
  shore:Float32Array
  puddleLevel:Float32Array
  maps:Record<string,Float32Array>
  filtered(distance:number,pixelsPerRadian?:number):GroundLevel
  waterTriangles():Float32Array
}
