// The blades' shadows' shader run on the processor (`shadowWgsl.test.ts` and its sibling): the shipped
// text's entries, the tolerance the twin is held to, a sun's map and the views of it.
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { type BladeShadowSpace } from './shadow.ts'
import {
  bladeShadowBentWgsl,
  bladeShadowCoverWgsl,
  bladeShadowDetWgsl,
  bladeShadowNearWgsl,
  bladeShadowPoseWgsl,
  bladeShadowRowsWgsl,
  bladeShadowSlabWgsl,
  bladeShadowSpanWgsl,
  bladeShadowSpaceWgsl,
  bladeShadowToLightWgsl,
} from './shadowWgsl.ts'

export type V2 = [number, number]
export type V3 = [number, number, number]

export const run = shaderRun<{
  bladeShadowPose(
    slice: number,
    level: number,
    wind: number,
    last: number,
    uncached: boolean,
  ): number
  bladeShadowSpace(
    m: Mat,
    high: V3,
    low: V3,
    eyeHigh: V3,
    eyeLow: V3,
    ax: V3,
    ay: V3,
    az: V3,
  ): BladeShadowSpace
  bladeShadowDet(s: BladeShadowSpace): number
  bladeShadowSlab(
    s: BladeShadowSpace,
    det: number,
    lo: V2,
    hi: V2,
    y0: number,
    y1: number,
    eye: V3,
  ): number[]
  bladeShadowNear(s: BladeShadowSpace, c: V2, half: number, y: V2, eye: V3, lo: V2, hi: V2): boolean
  bladeShadowCover(a: V3, b: V3, c: V3, p: V2): number[]
  bladeShadowSpan(a: V3, b: V3, c: V3, y: number): number[]
  bladeShadowRows(tall: number): number
  bladeShadowToLight(d: V3): number[]
  bladeShadowBent(m: Mat, base: V2, lo: V2, hi: V2, bent: number[], y: V2): boolean
}>(
  wgslModule(
    bladeShadowBentWgsl,
    bladeShadowPoseWgsl,
    bladeShadowSpaceWgsl,
    bladeShadowDetWgsl,
    bladeShadowSlabWgsl,
    bladeShadowNearWgsl,
    bladeShadowCoverWgsl,
    bladeShadowSpanWgsl,
    bladeShadowRowsWgsl,
    bladeShadowToLightWgsl,
  ),
  [
    'bladeShadowBent',
    'bladeShadowPose',
    'bladeShadowSpace',
    'bladeShadowDet',
    'bladeShadowSlab',
    'bladeShadowNear',
    'bladeShadowCover',
    'bladeShadowSpan',
    'bladeShadowRows',
    'bladeShadowToLight',
  ],
  {},
)

export const close = (
  a: readonly number[],
  b: readonly number[],
  tolerance: number,
  what: string,
) => {
  assert.equal(a.length, b.length, what)
  for (let k = 0; k < a.length; k++)
    assert.ok(Math.abs(a[k]! - b[k]!) <= tolerance, `${what}: ${a} against ${b}`)
}

/** A sun's map: the world turned to the light's frame (`d` the way it travels), then scaled to UV
 *  over `across` metres about the shifted origin, its depth along the light over `depth` metres,
 *  column-major as the engine's (`shiftedToMapUv`). */
export function sunMap(d: V3, across: number, depth = 200): number[] {
  const l = Math.hypot(...d),
    f = d.map((v) => v / l) as V3
  const up: V3 = Math.abs(f[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]
  let r: V3 = [
    up[1] * f[2] - up[2] * f[1],
    up[2] * f[0] - up[0] * f[2],
    up[0] * f[1] - up[1] * f[0],
  ]
  const rl = Math.hypot(...r)
  r = r.map((v) => v / rl) as V3
  const u: V3 = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]]
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = r[c]! / across
    m[4 * c + 1] = -u[c]! / across
    // The depth grows toward the light: the nearest caster holds the most.
    m[4 * c + 2] = -f[c]! / depth
  }
  m[12] = 0.5
  m[13] = 0.5
  m[14] = 0.5
  m[15] = 1
  return m
}

export const SUNS: V3[] = [
  [0.3, -1, 0.2],
  [1, -0.12, 0.4],
  [-0.2, -0.05, -1],
  [0, -1, 0.0001],
]
export const AXES: [V3, V3, V3][] = [
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  // A terrain turned a sixth of a turn and stretched along its x.
  [
    [1.2 * Math.cos(1), 0, -1.2 * Math.sin(1)],
    [0, 0.9, 0],
    [Math.sin(1), 0, Math.cos(1)],
  ],
]

/** A view of `sun`'s map about an eye at `eye` in the world, `shift` its own shift. */
export function spaceOf(sun: V3, axes: [V3, V3, V3], eye: V3) {
  const m = sunMap(sun, 80)
  const shift: V3 = [-eye[0] + 0.25, -eye[1] - 0.5, -eye[2] + 0.125]
  const high = shift.map(Math.fround) as V3,
    low = shift.map((v, k) => v - high[k]!) as V3
  const eyeHigh = eye.map(Math.fround) as V3,
    eyeLow = eye.map((v, k) => v - eyeHigh[k]!) as V3
  return { m, args: [high, low, eyeHigh, eyeLow, ...axes] as const }
}
