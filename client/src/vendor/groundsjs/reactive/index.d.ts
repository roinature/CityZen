// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import type { Camera, ColorRepresentation, Group, Mesh, ShaderMaterial, Vector3 } from 'three'
import type { GroundNormal, HeightFunction, XZPoint } from '../height.js'

export type ReactiveMaterial = 'snow' | 'mud' | 'sand' | 'wetSand'
export type ReactiveQuality = 'high' | 'medium' | 'low'
export interface Weather {
  /** Accumulation in metres per second. */
  snowfall?: number
  /** Wind transport from zero to one. */
  wind?: number
}

export interface DeformationOptions extends Weather {
  material?: ReactiveMaterial
  /** Height of undisturbed terrain in metres, before adding relief. */
  height?: HeightFunction
  /** Maximum compression in metres. */
  depth?: number
  /** Scale of the undisturbed relief. Set to zero for a custom height function alone. */
  relief?: number
  seed?: number
  quality?: ReactiveQuality
  /** Samples per side, a multiple of 32 from 128 to 1024. */
  resolution?: number
  /** Width of the tracking square, in metres. */
  size?: number
  centre?: XZPoint
}

export interface GroundStamp {
  kind?: 'foot' | 'tyre' | 'body' | 'sledge'
  x: number
  z: number
  /** Optional start of a continuous sweep in ground coordinates. */
  fromX?: number
  fromZ?: number
  /** Forward tangent, defaults to (0, -1). */
  dx?: number
  dz?: number
  /** Full contact width and length, in metres. */
  width?: number
  length?: number
  side?: -1 | 1
  pressure?: number
  impact?: number
  /** Absolute slip distance and signed rolling distance, in metres. */
  slip?: number
  travel?: number
  /** A scuff or leg sweep instead of a sharply planted heel. */
  drag?: boolean
}

export interface ReactiveSample {
  height: number
  normal: GroundNormal
  undisturbed: number
  sinkDepth: number
  waterDepth: number
  compaction: number
  resistance: number
  slide: number
  grip: number
  cover: number
  wet: number
  hard: false
  kind: 'snow' | 'mud' | 'sand'
  name: ReactiveMaterial
  material: ReactiveMaterial
}

export interface Deformation {
  readonly material: ReactiveMaterial
  readonly depth: number
  readonly size: number
  readonly resolution: number
  readonly quality: ReactiveQuality
  readonly cell: number
  readonly time: number
  readonly x: number
  readonly z: number
  readonly stats: Readonly<{ active: number; ticks: number; stamps: number; revision: number; bytes: number }>
  move(x: number, z: number): boolean
  stamp(mark: GroundStamp): boolean
  step(seconds?: number): number
  at(x: number, z: number): number
  surfaceAt<T extends object = {}>(x: number, z: number, out?: T): T & ReactiveSample
  setWeather(weather: Weather): void
  clear(): void
  dispose(): void
}

export interface ReactiveGround extends Deformation {
  group: Group
  mesh: Mesh<import('three').BufferGeometry, ShaderMaterial>
  uniforms: ShaderMaterial['uniforms']
  setSun(direction: Vector3, direct?: ColorRepresentation, ambient?: ColorRepresentation): void
  update(camera?: Pick<Camera, 'position'>): void
}
export interface ReactiveGroundOptions extends DeformationOptions { sun?: Vector3 }
export function createDeformation(options?: DeformationOptions): Deformation
export function createReactiveGround(options?: ReactiveGroundOptions): ReactiveGround
