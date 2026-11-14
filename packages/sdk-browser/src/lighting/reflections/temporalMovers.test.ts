// A reflection of what moves by itself (`temporalPixel`, run in JavaScript by `shaderRun`): whatever the lobe whose hit is read, a hit
// the screen shows moving is followed — its history read where its image stood —, and a history that reflected a mover is kept only so
// read: the surface's, which follows the road, not the car, never stands for it, and where the mover's reflection left the pixel
// neither is kept — no trail behind a wheel. What the history is told it reflected is written beside its count (`historyMover`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const SIZE = [64, 32]
/** The depth of the road, a plane z = 0 facing +z, in the last view. */
const ROAD = 10

/** The last view, orthographic, looking along −z as this one: a world point (x, y, z) at device (x / 4 + bx, y / 4 + by), its depth
 *  10 − z, so that the pixel's point, the origin, and its hit's image 20 m behind the road stand at the centre of texel (20, 10); an
 *  image half a metre to the left, four pixels left, at texel (16, 10). */
function lastView() {
  const bx = 20.5 / 32 - 1
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, ROAD, 1]
  const inverse = new Mat([...invertMatrix4(new Float64Array(16), m)])
  return { radianceViewProj: new Mat(m), radianceInverse: inverse }
}

/** A history texel as the stand-ins tell it: its light (in red), whether it holds, its moment, its count, its depth, whether what it
 *  reflected moved by itself. */
type Texel = [number, number, number, number, number, boolean]

/** How the pixel runs: its hit's motion (`temporalHitMotion`: known, its image's shift, whether it was followed), the history every
 *  texel holds (`texel`), and the texels loaded (`loads`). */
interface Run {
  motion: { known: boolean; shift: number[]; moves: boolean }
  texel: (x: number) => Texel
  loads?: number[][]
}

/** What the pixel (20, 10) of a lobe of roughness 0.2 stores — its hit read (a narrow lobe), traced at full resolution, its resolved
 *  light 0.5 in red, its ray's hit 20 m on, the setting twelve images, the window 0.5 ± 0.1. */
function stored({ motion, texel, loads = [] }: Run): Stored {
  const HISTORY = {}
  return temporalPixelOf(0.2, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      lobe: [0, 0, 0, 0],
      viewProj: IDENTITY,
      ...lastView(),
    },
    historyIn: HISTORY,
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    textureLoad: (texture: object, at: number[]) =>
      texture === HISTORY ? (loads.push([at[0]!, at[1]!]), texel(at[0]!)) : [0, 0, 0, 0],
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], 0, 0],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    historyMover: (t: Texel) => t[5],
    reflectionDenoised: (c: number[]) => c,
    freshHit: () => 20,
    temporalHitMotion: () => motion,
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [0.6, 0.1, 0.1],
    }),
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)
/** A texel of eleven images at the road's depth, its light `light`, the mover's reflection where `mover`. */
const held = (light: number, mover: boolean): Texel => [light, 1, 0, 11, ROAD, mover]
const STILL = { known: true, shift: [0, 0, 0], moves: false }
/** The car moved half a metre to the right since the last image: its reflection's image half a metre to the left of a still one's. */
const DRIVEN = { known: true, shift: [0.5, 0, 0], moves: true }

test('a rough lobe’s hit that moves by itself is followed: its history read where its image stood, kept though it reflected the mover; the road’s own, which reflected the car where it stood, dropped', () => {
  // Texel (16, 10) holds the car's reflection where it stood, 0.45; the pixel's own (20, 10) the car's other part, 0.9.
  const loads: number[][] = []
  const pixel = stored({ motion: DRIVEN, texel: (x) => held(x === 16 ? 0.45 : 0.9, true), loads })
  assert.deepEqual(loads[0], [16, 10], 'the hit read where its image stood')
  // The hit's history alone, inside the window: its eleven images and this one.
  assert.equal(pixel.count, 12)
  near(pixel.light[0]!, 0.45 + (0.5 - 0.45) / 12, 'the followed history')
  assert.equal(pixel.mover, true, 'it tells the next image it reflects a mover')
})

test('where a mover’s reflection left the pixel — its hit now still —, no history that reflected the mover is kept: the fresh light, no trail', () => {
  // The wheel's dark reflection, 0.45, in the pixel's own texel; this image's hit is the still road behind it.
  const trail = stored({ motion: STILL, texel: () => held(0.45, true) })
  assert.equal(trail.count, 0)
  near(trail.light[0]!, 0.5, 'the image’s own light')
  assert.equal(trail.mover, false)
  // The same history, nothing of it a mover's: kept, its eleven images and this one, as before.
  const still = stored({ motion: STILL, texel: () => held(0.45, false) })
  assert.equal(still.count, 12)
  near(still.light[0]!, 0.45 + (0.5 - 0.45) / 12, 'kept')
})

test('a hit followed onto texels that reflected no mover keeps them; one whose motion is not known keeps the history it reads as before', () => {
  // The car just came into the reflection: where its image stood the road reflected the sky, no mover.
  assert.equal(stored({ motion: DRIVEN, texel: () => held(0.45, false) }).count, 12)
  // Off the screen or hidden: not known, not followed — the history as it was, none of it a mover's.
  const unknown = { known: false, shift: [0, 0, 0], moves: false }
  const kept = stored({ motion: unknown, texel: () => held(0.45, false) })
  assert.deepEqual([kept.count, kept.mover], [12, false])
})

test('a history texel holds whether what it reflected moves by itself in its count’s sign bit, the count read whole beside it', () => {
  const texels = shaderRun<{
    historyPack: (
      r: number[],
      depth: number,
      moment: number,
      count: number,
      mover: boolean,
    ) => number[]
    historyCount: (t: number[]) => number
    historyMover: (t: number[]) => boolean
  }>(wgslModule(REFLECTION_TEXEL_WGSL), ['historyPack', 'historyCount', 'historyMover'], {})
  for (const mover of [false, true]) {
    const t = texels.historyPack([1, 1, 1], 10, 0.5, 7.25, mover)
    assert.deepEqual([texels.historyCount(t), texels.historyMover(t)], [7.25, mover], `${mover}`)
  }
})
