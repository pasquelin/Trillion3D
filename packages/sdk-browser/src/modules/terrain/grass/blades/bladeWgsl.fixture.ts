// The blades' shader run on the processor (`bladeWgsl.test.ts`, `bladeMotion.test.ts`): the draw's values,
// a variety to draw, the runner over the shipped text and the tolerance the twin is held to.
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { TerrainLayer } from '../../layers.ts'
import {
  BLADE_DRAW,
  BLADE_DRAW_PARTS_WGSL,
  bladeColourWgsl,
  bladeCurveWgsl,
  bladeJitterWgsl,
  bladeLookWgsl,
  bladeOcclusionWgsl,
  bladeRoughnessWgsl,
  bladeLobeWgsl,
  bladeShadeWgsl,
  bladeTiltWgsl,
  bladeTintOfWgsl,
  bladeVertexAtWgsl,
} from './bladeWgsl.ts'
import {
  bladeDrawValues,
  bladeSpace,
  createBladeSpace,
  writeBladeDraw,
  type BladeCurve,
  type BladeDrawValues,
} from './blade.ts'
import { wordViews } from '../../../../gpu/core/wordViews.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'

/** The length of a spine's Bézier, summed over `steps` chords: what the tests hold the curve's
 *  length to. */
export function bladeCurveLength({ p1, p2 }: BladeCurve, steps = 512) {
  let sum = 0,
    last: [number, number, number] = [0, 0, 0]
  for (let k = 1; k <= steps; k++) {
    const t = k / steps,
      a = 2 * (1 - t) * t,
      b = t * t
    const p: [number, number, number] = [
      a * p1[0] + b * p2[0],
      a * p1[1] + b * p2[1],
      a * p1[2] + b * p2[2],
    ]
    sum += length3(p[0] - last[0], p[1] - last[1], p[2] - last[2])
    last = p
  }
  return sum
}

export const LAYERS: TerrainLayer[] = [{ name: 'rock' }, { name: 'grass' }]

export function variety(
  fields: Record<string, unknown> = {},
  blades: Record<string, unknown> = {},
) {
  const grass = checkedGrass(
    { layer: 'grass', varieties: [{ blades, ...fields } as never] },
    LAYERS,
  )
  return grass.blades[0] as CheckedBlades
}

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** The raster's uniform for `blades` on a terrain of world matrix `m`, written then read back. */
export function drawOf(blades: CheckedBlades, m: number[] = IDENTITY): BladeDrawValues {
  const space = createBladeSpace()
  assert.ok(bladeSpace(space, m))
  const words = wordViews(new ArrayBuffer(4 * BLADE_DRAW.words))
  writeBladeDraw(words.f, words.u, blades, {
    worldToClip: IDENTITY,
    viewToClip: IDENTITY,
    beforeToClip: IDENTITY,
    space,
    eyeLocal: [3, 2, -4],
    eyeWorld: [103, 2, 96],
    forward: [0, 0, 1],
    focal: 900,
    near: 0.1,
    ranges: [0, 65536, 196608, 458752],
    minPixels: 1,
    moving: true,
  })
  return bladeDrawValues(words.f, words.u)
}

export const DRAW = drawOf(variety({}, { lean: 0.3, bend: 0.5, twist: 0.4, tipTaper: 0.7 }))

export function runner(draw: BladeDrawValues) {
  return shaderRun<{
    bladeLook(packed: number): {
      height: number
      yaw: number
      width: number
      dry: number
      tone: number
    }
    bladeJitter(root: number[]): number
    bladeTilt(facing: number[], windV: number[], push: number[], u: number): number[]
    bladeCurve(height: number, tilt: number[]): BladeCurve
    bladeVertexAt(
      i: number,
      rows: number,
      curve: BladeCurve,
      yaw: number,
      toEye: number[],
      turn: number,
      twist: number,
      width: number,
    ): { offset: number[]; normal: number[]; t: number }
    bladeTintOf(tint: number): number[]
    bladeOcclusion(t: number, weight: number): number
    bladeShade(t: number, push: number[], weight: number): number
    bladeRoughness(push: number[]): number
    bladeLobe(
      face: number[],
      ground: number[],
      toward: number[],
      blend: number,
      fade: number,
      rough: number,
    ): number[]
    bladeColour(
      look: { height: number; yaw: number; width: number; dry: number; tone: number },
      tint: number[],
      t: number,
      shade: number,
    ): number[]
  }>(
    wgslModule(
      ...BLADE_DRAW_PARTS_WGSL,
      bladeLookWgsl,
      bladeJitterWgsl,
      bladeTiltWgsl,
      bladeCurveWgsl,
      bladeVertexAtWgsl,
      bladeTintOfWgsl,
      bladeOcclusionWgsl,
      bladeShadeWgsl,
      bladeRoughnessWgsl,
      bladeLobeWgsl,
      bladeColourWgsl,
    ),
    [
      'bladeLook',
      'bladeJitter',
      'bladeTilt',
      'bladeCurve',
      'bladeVertexAt',
      'bladeTintOf',
      'bladeOcclusion',
      'bladeShade',
      'bladeRoughness',
      'bladeLobe',
      'bladeColour',
    ],
    { draw: { ...draw, worldToClip: new Mat(draw.worldToClip) } },
  )
}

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
