// A front pixel the jitter puts on a pane one image and on a mullion beside it the next (`temporalPixel`, `temporalHeld`, run image
// after image in JavaScript by `shaderRun`, its history fed back), #1598: present, it accumulates; absent — the front surface reflects
// nothing there this image —, it hands on the history its texel holds, at rest, for the next image on the pane to read whole. Its count
// grows as a standing view's does, under movers elsewhere where its layer drew no motion of its own; it was read back from none at
// every image it came back to the pane, count 0, the readback's `glass-pixel` at (1745, 210) of `stillRun200`. The last pass reads no
// history of a pixel with no surface's normal: the front absent there.
// Mutants, each red here: the absent front handing on none (`!reflects` returning none for both layers); its place told by the front
// layer's point, which holds none (`surfacePointAt(layer, …)`); its own stillness not asked (`frontStillAt` dropped); the last pass's
// guard dropped (a neighbour with no normal weighs NaN).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { filtered, history, near } from './bilateralTop.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const SIZE = [64, 32]
const DEPTH = 10
/** A texel that holds no history. */
const NONE = [0, 0, 0, 0, 0, false]
/** The layers' motion the last image drew (`frontMotion`). */
const MOTION = {}
/** The front layer's point and the opaque one's at the pixel: the front layer holds none where no front surface covers it. */
const FRONT_POINT = [0, 0, 0]
const OPAQUE_POINT = [0, 0, 0.001]
const ABSENT_POINT = [Number.NaN, Number.NaN, Number.NaN]

/** The last view, orthographic, looking along −z as this one: the pixel's point at the centre of texel (20, 10), or half a texel right of
 *  it where the view `moved`. */
function lastView(moved: boolean) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, DEPTH, 1]
  return {
    radianceViewProj: new Mat(m),
    radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]),
  }
}

/** How the images run: the view's stillness bits (`ReflectionView.temporal.w`), the layers' motion drawn at the pixel, the view `moved`,
 *  the surface (the front one by default), and whether the surface covers the pixel at image `k` (on the pane one image in two). */
interface Run {
  word: number
  images: number
  drawn?: number[]
  moved?: boolean
  layer?: number
  present?: (k: number) => boolean
}

/** What the pixel writes at each image: the count of the history it stores, the history its texel held handed on (`handed`), or none. */
type Written = { count: number } | { handed: number } | null

function images(run: Run): Written[] {
  const { layer = 1, present = (k: number) => k % 2 === 0, drawn = [0, 0] } = run
  const written: Written[] = []
  let texel: unknown[] = NONE
  for (let k = 0; k < run.images; k++) {
    const HISTORY = {}
    const on = present(k)
    const scope = {
      reflectionView: {
        traced: [1, 0, 0, 0],
        temporal: [0, 0, 0, run.word],
        denoise: [12, 1, 0.03, 10],
        radiance: [...SIZE, 0, 0],
        jitter: [0, 0, 0, 0],
        slab: [0.01, 0, 1, 0],
        lobe: [0, 0, 0, 0],
        viewProj: IDENTITY,
        ...lastView(run.moved ?? false),
      },
      historyIn: HISTORY,
      frontMotion: MOTION,
      reflectionDone: () => true,
      view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
      // Absent, the surface resolves nothing and reflects nothing.
      temporalShare: () => (on ? [0.5, 0, 0, 1] : [0, 0, 0, 0]),
      surfaceReflects: () => on,
      surfacePointAt: (surface: number) =>
        surface === 0 ? OPAQUE_POINT : on ? FRONT_POINT : ABSENT_POINT,
      interleavedGradientNoise: () => 0.5,
      temporalOwnMotion: () => [0, 0],
      temporalOwnDepth: () => 0,
      temporalVectorsAt: () => [0, 0, 0, 0],
      hasOwnMotion: () => false,
      temporalIn: {},
      textureLoad: (texture: object) => {
        if (texture === MOTION) return [...drawn, 0, 1]
        return texture === HISTORY ? texel : [0, 0, 0, 0]
      },
      historyValid: (t: unknown[]) => Number(t[1]) > 0,
      texelRadiance: (t: number[]) => [t[0], 0, 0],
      historyMoment: (t: number[]) => t[2],
      historyCount: (t: number[]) => t[3],
      historyDepth: (t: number[]) => t[4],
      historyMover: (t: unknown[]) => t[5],
      reflectionDenoised: (c: number[]) => c,
      freshHit: () => 20,
      temporalHitMotion: () => ({ known: true, shift: [0, 0, 0], moves: false }),
      reflectionBlock: () => [1, 1],
      reflectionJitter: () => [0, 0],
      temporalWindow: () => ({
        centre: [0.5, 0, 0],
        extent: [0.2, 0.1, 0.1],
        low: [0.3, -0.1, -0.1],
        high: [0.7, 0.1, 0.1],
      }),
    }
    const out = temporalPixelOf(0, scope, layer) as Stored | unknown[]
    if (!Array.isArray(out)) {
      written.push({ count: out.count })
      texel = [out.light[0], 1, out.moment, out.count, DEPTH, out.mover]
    } else if (Number(out[1]) > 0) {
      // Handed on: the texel the last image left, kept as it is.
      written.push({ handed: Number(texel[3]) })
    } else {
      written.push(null)
      texel = NONE
    }
  }
  return written
}

/** The counts the pixel stores at the images it is on the pane. */
const counts = (written: Written[]) => written.flatMap((w) => (w && 'count' in w ? [w.count] : []))

test('a front pixel on the pane one image in two, at a standing view, hands its history on where it is absent and its count grows (#1598)', () => {
  // A still image: nothing moves (the bits 1 and 2).
  const standing = images({ word: 3, images: 24 })
  assert.deepEqual(counts(standing), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  assert.deepEqual(standing[1], { handed: 0 })
  assert.deepEqual(standing[23], { handed: 11 })
})

test('under movers elsewhere, a front pixel whose layer drew no motion of its own grows as at a standing view; one that moves, or a camera that moved, hands on none (#1598)', () => {
  // The view's fourth bit alone: a car's window drives, the camera stands, the pane drew none.
  const still = images({ word: 8, images: 24 })
  assert.deepEqual(still, images({ word: 3, images: 24 }))
  // The pane drew a motion of its own, or an unknown one: none handed on, the history read back from none.
  for (const drawn of [
    [0.5, 0],
    [NO_LAYER_MOTION, NO_LAYER_MOTION],
  ]) {
    const moving = images({ word: 8, images: 12, drawn })
    assert.ok(
      moving.every((w, k) => (k % 2 === 1 ? w === null : true)),
      `${drawn}`,
    )
    assert.ok(
      counts(moving).every((c) => c === 0),
      `${drawn}: ${counts(moving)}`,
    )
  }
  // No bit: the image's stillness unsaid, the camera may have moved.
  assert.ok(images({ word: 0, images: 6 }).every((w, k) => (k % 2 === 1 ? w === null : true)))
  // The camera moved half a texel: no texel stands where its point was drawn.
  assert.equal(images({ word: 3, images: 2, moved: true })[1], null)
})

test('the opaque surface hands on nothing where it reflects nothing, as before (#1598)', () => {
  const opaque = images({ word: 3, images: 6, layer: 0 })
  assert.deepEqual(
    opaque.filter((_, k) => k % 2 === 1),
    [null, null, null],
  )
})

test('the last pass reads no history of a neighbour with no surface’s normal, the front surface absent there (#1598)', () => {
  // A noisy pixel among brighter neighbours: their history pulls it up where they hold a surface, none where they hold no normal.
  const field = { own: history(0.5, 0.4, 12), other: history(2, 0, 12) }
  assert.ok(filtered(field) > 0.55)
  const absent = filtered({ ...field, normal: [0, 0, 0] })
  near(absent, 0.5, 'its own history alone')
})
