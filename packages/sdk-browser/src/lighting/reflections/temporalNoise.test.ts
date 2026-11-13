// What a reflection's history keeps of its own noise through the accumulation (`temporalPixel`, run in JavaScript by `shaderRun`): the
// second moment of its luminance carried with the light the clamp left the history at — a light that changed is never taken for its
// noise, which the last filter reads —; and, read at rest, the box it is held in reaching that noise round the window's centre, at the
// window's light, so the centre's swing keeps a converged history whole while a change past it is held, its count cut, at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const SIZE = [64, 32]
/** The depth of the pixel's surface in the last view, and of every history texel. */
const DEPTH = 10

/** The last view, orthographic: a world point (x, y, z) at device (x / 4 + bx, y / 4 + by), its depth 10 − z, so that the pixel's
 *  point, the origin, stands at the centre of texel (20, 10) — a still view's read, at rest —, or half a texel right of it where the
 *  view `moved`, read between texels. */
function lastView(moved: boolean) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, -1, 0, bx, 1 - 10.5 / 16, DEPTH, 1]
  const inverse = new Mat([...invertMatrix4(new Float64Array(16), m)])
  return { radianceViewProj: new Mat(m), radianceInverse: inverse }
}

/** A history as every texel holds it: its light (in red), its luminance's second moment, its count. */
interface Held {
  light: number
  moment: number
  count: number
}
/** How the pixel runs: whether the view moved half a texel since the last image, and the window round it, its centre in red and its
 *  extent (0.5 ± 0.05 by default). */
interface Run {
  moved?: boolean
  centre?: number
  extent?: number
}

/** What the pixel (20, 10) stores, its lobe of roughness 0.7 (no hit read: its surface's history alone), its resolved light 0.5 in
 *  red — a luminance of 0.5, a moment of 0.25 —, every history texel `held` at the surface's depth, the setting twelve images. */
function stored(held: Held, { moved = false, centre = 0.5, extent = 0.05 }: Run = {}): Stored {
  const HISTORY = {}
  const texel = [held.light, 1, held.moment, held.count, DEPTH]
  return temporalPixelOf(0.7, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      lobe: [0, 0, 0, 0],
      viewProj: IDENTITY,
      ...lastView(moved),
    },
    historyIn: HISTORY,
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    textureLoad: (texture: object) => (texture === HISTORY ? texel : [0, 0, 0, 0]),
    historyValid: (t: number[]) => t[1]! > 0,
    texelRadiance: (t: number[]) => [t[0], 0, 0],
    historyMoment: (t: number[]) => t[2],
    historyCount: (t: number[]) => t[3],
    historyDepth: (t: number[]) => t[4],
    reflectionDenoised: (c: number[]) => c,
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    temporalWindow: () => ({
      centre: [centre, 0, 0],
      extent: [extent, extent, extent],
      low: [centre - extent, -extent, -extent],
      high: [centre + extent, extent, extent],
    }),
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} against ${b}`)
/** The deviation a stored pixel's moment gives round its light: what the next image and the last filter read as its noise. */
const deviationOf = ({ light, moment }: Stored) => Math.sqrt(Math.max(moment - light[0]! ** 2, 0))

test('a history whose light the clamp moved carries its moment with it: a light that went down keeps the history’s own noise, never the change taken for noise', () => {
  // A history of 1.0, deviation 0.1, eleven images, where the image's light fell to 0.5 (the window 0.5 ± 0.05), read in motion: held
  // to 0.55, trusted at a quarter, 3.75 images, its light 0.55 − 0.05 / 3.75.
  const dimmed = stored({ light: 1, moment: 1.01, count: 11 }, { moved: true })
  near(dimmed.count, 3.75, 'the count cut')
  near(dimmed.light[0]!, 0.55 - 0.05 / 3.75, 'its light')
  // Its spread 0.01 kept round 0.55, the image's 0.25 taken at 1 / 3.75: a deviation of 0.088 — where the moment carried as it was
  // read gave 0.72, past half the light, and the last filter blurred the pixel as noisy for a dozen images.
  near(dimmed.moment, 0.01 + 0.55 ** 2 + (0.25 - 0.01 - 0.55 ** 2) / 3.75, 'its moment')
  assert.ok(deviationOf(dimmed) < 0.1, `${deviationOf(dimmed)}`)
  // A light that went up: held to 0.45 from 0.1, its spread 0.01 kept round it.
  const brightened = stored({ light: 0.1, moment: 0.02, count: 11 }, { moved: true })
  near(brightened.moment, 0.01 + 0.45 ** 2 + (0.25 - 0.01 - 0.45 ** 2) / 3.75, 'brightened')
  // A history the clamp leaves where it is carries its moment as it was: twelve images, the image's 0.25 at a twelfth.
  const kept = stored({ light: 0.52, moment: 0.52 ** 2 + 0.01, count: 11 }, { moved: true })
  assert.equal(kept.count, 12)
  near(kept.moment, 0.52 ** 2 + 0.01 + (0.25 - 0.52 ** 2 - 0.01) / 12, 'as it was')
})

test('a still view’s converged history is held no nearer the window’s centre than its own noise at the window’s light: the centre’s swing keeps it whole; a change past it is held, its count cut, at once', () => {
  // A history of 0.5, deviation 0.1, eleven images; the window's centre this image 0.58 — its pixels share their rays, so it swings by
  // their noise —, its extent 0.02.
  const held = { light: 0.5, moment: 0.25 + 0.01, count: 11 }
  const swung = { centre: 0.58, extent: 0.02 }
  // At rest: the box 0.58 ± 0.1 holds it, trusted whole: twelve images.
  assert.equal(stored(held, swung).count, 12)
  // Read between texels: held to 0.56 by the extent, trusted at 0.75 · (1 − 0.06 / 0.1) + 0.25: 11 · 0.55 + 1 = 7.05 images.
  near(stored(held, { ...swung, moved: true }).count, 7.05, 'in motion, as before')
  // At rest, a light gone out (the window 0 ± 0.005): none of the noise reached, held to 0.005, trusted at a quarter, 3.75 images —
  // the image's own light, 0.5 here, taken at 1 / 3.75.
  const out = stored(held, { centre: 0, extent: 0.005 })
  near(out.count, 3.75, 'a light gone out')
  near(out.light[0]!, 0.005 + (0.5 - 0.005) / 3.75, 'held to the window')
  // A light halved (0.25 ± 0.02): half the history's noise reached, 0.05: held to 0.3.
  const halved = stored(held, { centre: 0.25, extent: 0.02 })
  near(halved.count, 3.75, 'a light halved')
  near(halved.light[0]!, 0.3 + (0.5 - 0.3) / 3.75, 'held to the scatter at its light')
  // A light raised past the noise (0.8 ± 0.02): the history's own, 0.1: held to 0.7.
  const raised = stored(held, { centre: 0.8, extent: 0.02 })
  near(raised.count, 3.75, 'a light raised')
  near(raised.light[0]!, 0.7 + (0.5 - 0.7) / 3.75, 'held to the scatter')
})
