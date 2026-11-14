// A still mirror's reflection converges (`temporalPixel`, run image after image in JavaScript by `shaderRun`, its history fed back): its
// ray's answer turns between two values by the view's noise and the jitter — a hit at the screen's border taken by chance, the draw a
// still eye's jitter moves —, whose cycles, 8 and the prime 37 of a half-scale view, never repeat in step. Settled at rest, its history
// holds the setting's images for each turn of the noise, so the image it shows stops swinging and its mean is the answer's mean; in
// motion, on a hit followed moving, or once the clamp moves it, the law as before. The last filter reads a settled history's noise as
// its mean carries it. The front surface settles where its layer drew no motion of its own (#1598): red where the layers' motion is not
// read (`frontStillAt` as `reflectionFrontStill` in the settled test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { taaJitter, upscalePhases } from '../../post/taa/jitter.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { REFLECTION_NOISE_TURNS } from './constants.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { filtered, history, near } from './bilateralTop.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const SIZE = [64, 32]
const DEPTH = 10
/** The two answers of the pixel's ray: the lit facade it meets, and the dark one it takes where the draw goes the other way. */
const BRIGHT = 1
const DARK = 0.2
/** The jitter's cycle of a view drawn at half the display's size, and the images over which both it and the noise come round. */
const PHASES = upscalePhases(1, 2)
const CYCLE = PHASES * REFLECTION_NOISE_TURNS

const { interleavedGradientNoise } = shaderRun<{
  interleavedGradientNoise: (p: number[], frame: number) => number
}>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['interleavedGradientNoise'], {})
const jitter = new Float64Array(2)
/** The pixel (20, 10)'s ray's answer at image `k`: bright where the chance its hit is taken — 0.7, moved by a fifth of the jitter's
 *  offset across the pixel — reaches the noise of its pixel at the image's turn (`reflectionEdgeNoise`), dark elsewhere. */
function answer(k: number) {
  taaJitter(k, jitter, PHASES)
  return 0.7 + 0.2 * jitter[0]! >= interleavedGradientNoise([20.5, 10.5], k % 8) ? BRIGHT : DARK
}
/** The answers' mean over the whole cycle: what a still mirror should show. */
let MEAN = 0
for (let k = 0; k < CYCLE; k++) MEAN += answer(k) / CYCLE

/** The last view, orthographic, looking along −z as this one: the pixel's point, the origin, and its hit's image 20 m behind the mirror
 *  at the centre of texel (20, 10) — or half a texel right of it where the view `moved`. */
function lastView(moved: boolean) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, DEPTH, 1]
  return {
    radianceViewProj: new Mat(m),
    radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]),
  }
}

type Motion = { known: boolean; shift: number[]; moves: boolean }
const STILL: Motion = { known: true, shift: [0, 0, 0], moves: false }
/** The layers' motion the last image drew (`frontMotion`), loaded as the run says it was drawn at the pixel. */
const MOTION = {}

/** How the images run: the lobe's roughness, the view `moved` half a texel since each last image, the hit's motion, the light every
 *  answer is scaled by at image `k`, the surface (`layer`, the opaque one by default), the view's stillness bits
 *  (`ReflectionView.temporal.w`: none by default, something in the image moving by itself) and the layers' motion drawn at the pixel
 *  (`drawn`, none). */
interface Run {
  rough: number
  images: number
  moved?: boolean
  motion?: Motion
  light?: (k: number) => number
  layer?: number
  word?: number
  drawn?: number[]
}

/** What the pixel stores image after image, its history the one it stored the image before; its window, the pixels round it whose rays
 *  turn as its own: the 3 × 3 holds both answers, its mean between them, its extent theirs apart (the light's scale applied). */
function images(run: Run): Stored[] {
  const { rough, images: count, moved = false, motion = STILL, light = () => 1 } = run
  const stored: Stored[] = []
  let held: Stored | null = null
  for (let k = 0; k < count; k++) {
    const HISTORY = {}
    const last = held
    const texel = last
      ? [last.light[0], 1, last.moment, last.count, DEPTH, last.mover]
      : [0, 0, 0, 0, 0, false]
    const scale = light(k)
    const scope = {
      reflectionView: {
        traced: [1, 0, 0, 0],
        temporal: [0, 0, 0, run.word ?? 0],
        denoise: [12, 1, 0.03, 10],
        radiance: [...SIZE, 0, 0],
        jitter: [0, 0, 0, 0],
        slab: [0.01, 0, 1, 0],
        lobe: [0, 0, 0, 0],
        viewProj: IDENTITY,
        ...lastView(moved),
      },
      historyIn: HISTORY,
      frontMotion: MOTION,
      reflectionDone: () => true,
      view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
      temporalShare: () => [answer(k) * scale, 0, 0, 1],
      interleavedGradientNoise: () => 0.5,
      temporalOwnMotion: () => [0, 0],
      temporalOwnDepth: () => 0,
      temporalIn: {},
      textureLoad: (texture: object) => {
        if (texture === MOTION) return [...(run.drawn ?? [0, 0]), 0, 1]
        return texture === HISTORY ? texel : [0, 0, 0, 0]
      },
      historyValid: (t: number[]) => t[1]! > 0,
      texelRadiance: (t: number[]) => [t[0], 0, 0],
      historyMoment: (t: number[]) => t[2],
      historyCount: (t: number[]) => t[3],
      historyDepth: (t: number[]) => t[4],
      historyMover: (t: unknown[]) => t[5],
      reflectionDenoised: (c: number[]) => c,
      freshHit: () => 20,
      temporalHitMotion: () => motion,
      reflectionBlock: () => [1, 1],
      reflectionJitter: () => [0, 0],
      temporalWindow: () => ({
        centre: [((BRIGHT + DARK) / 2) * scale, 0, 0],
        extent: [(BRIGHT - DARK) * scale, 0.1, 0.1],
        low: [DARK * scale, -0.1, -0.1],
        high: [BRIGHT * scale, 0.1, 0.1],
      }),
    }
    held = temporalPixelOf(rough, scope, run.layer)
    stored.push(held)
  }
  return stored
}

const shown = (s: Stored[]) => s.map((one) => one.light[0]!)
const swing = (values: number[]) => maxOf(values) - minOf(values)
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

test('a still mirror whose ray turns between two answers settles: the setting’s images for each turn of the noise, a swing over twelve images under an eighth of the two apart, its mean the answers’ own', () => {
  assert.equal(CYCLE, 296)
  assert.ok(MEAN > 0.55 && MEAN < 0.95, `the answers' mean ${MEAN}`)
  const settled = images({ rough: 0, images: 700 + CYCLE })
  // A true mirror: 12 · 8 images, where the short law held two and showed every image's answer half.
  assert.equal(settled.at(-1)!.count, 96)
  const last = shown(settled.slice(-12))
  assert.ok(swing(last) < (12 / 96) * (BRIGHT - DARK), `a swing of ${swing(last)}`)
  near(mean(shown(settled.slice(-CYCLE))), MEAN, 'the mean over a cycle', 5e-3)
  // The biased glass of a pane of 0.05, traced at 0.025: half a mirror, 12 · 4.5 images.
  near(images({ rough: 0.025, images: 120 }).at(-1)!.count, 54, 'half a mirror', 1e-5)
})

test('in motion, as before: the short law, whatever the history held', () => {
  const moving = images({ rough: 0, images: 60, moved: true })
  assert.ok(
    moving.every((one) => one.count <= 2),
    `${moving.map((one) => one.count)}`,
  )
  const glass = images({ rough: 0.025, images: 60, moved: true })
  assert.ok(
    glass.every((one) => one.count <= 7),
    `${glass.map((one) => one.count)}`,
  )
})

test('at rest, a hit whose motion is not known settles as a still one; a hit followed moving keeps the short law', () => {
  const unknown = { known: false, shift: [0, 0, 0], moves: false }
  assert.equal(images({ rough: 0, images: 120, motion: unknown }).at(-1)!.count, 96)
  const followed = { known: true, shift: [0, 0, 0], moves: true }
  assert.ok(images({ rough: 0, images: 60, motion: followed }).every((one) => one.count <= 2))
})

test('the front surface settles where no see-through surface moves by itself, though something else in the image does; where one may, it keeps its law (#1598)', () => {
  // The view's third bit (`reflectionFrontStill`): a car drives below the glass, whose panes stand.
  assert.equal(images({ rough: 0, images: 120, layer: 1, word: 4 }).at(-1)!.count, 96)
  const unsaid = images({ rough: 0, images: 60, layer: 1 })
  assert.ok(
    unsaid.every((one) => one.count <= 2),
    `${unsaid.map((one) => one.count)}`,
  )
})

test('the front surface settles where its layer drew no motion of its own, though a car’s window beside it drives; a pane that moves keeps its law (#1598)', () => {
  // The view's fourth bit alone (`frontStillAt`): the layers' motion the last image drew is their own, a see-through surface moves.
  assert.equal(images({ rough: 0, images: 120, layer: 1, word: 8 }).at(-1)!.count, 96)
  const moving = images({ rough: 0, images: 60, layer: 1, word: 8, drawn: [0.5, 0] })
  assert.ok(
    moving.every((one) => one.count <= 2),
    `${moving.map((one) => one.count)}`,
  )
})

test('a light quartered under a settled mirror is held by the clamp at once: its count cut to the setting’s before its trust, then to its law, its light gone down', () => {
  const quartered = (rough: number) =>
    images({ rough, images: 400, light: (k) => (k < 399 ? 1 : 0.25) }).slice(-2)
  // A true mirror settled at 96: the short law, two.
  const [mirror, mirrorNow] = quartered(0)
  assert.equal(mirror!.count, 96)
  assert.equal(mirrorNow!.count, 2)
  assert.ok(mirrorNow!.light[0]! < 0.4, `${mirrorNow!.light[0]} from ${mirror!.light[0]}`)
  // Half a mirror settled at 54: cut to the setting's twelve, trusted at a quarter — the clamp moved it past the window's extent —,
  // four images, where 54 trusted at a quarter would have kept the law's twelve.
  const [glass, glassNow] = quartered(0.025)
  near(glass!.count, 54, 'settled', 1e-5)
  near(glassNow!.count, 4, 'cut', 1e-9)
  assert.ok(glassNow!.light[0]! < 0.4, `${glassNow!.light[0]} from ${glass!.light[0]}`)
})

test('the last filter reads a history settled past the setting’s images by its mean’s noise: a spread of 0.8 of its light, noisy over twelve images, quiet over 96', () => {
  // A neighbour of 2, four taps round the pixel: a noisy pixel's filter pulls it up; a quiet, settled one keeps its own.
  assert.ok(filtered({ own: history(0.5, 0.4, 12), other: history(2, 0, 12) }) > 0.55)
  near(filtered({ own: history(0.5, 0.4, 96), other: history(2, 0, 96) }), 0.5, 'settled')
})
