// A mirror's light that is a mover's (`temporalPixel`, run in JavaScript by `shaderRun`, `temporalMostImages`): a true mirror's ray is its
// own pixel's, exact, and the history of a reflection that moves by itself is either resampled where its image stood, each image blurring
// its edges, or read where it no longer stands — so a true mirror's reflection of a mover is this image's alone, a near mirror's lerped up
// to the setting's by its rough share, a rough lobe's the setting's as before. The image after a mover stops then blends one exact image
// of its last pose with its own, where the resampled edges of the motion's two images, held by the 3 × 3's least and most of an edge, were
// forgotten as one over the count (the mirror chart at slow: the reflected block's outline 25.9 off the image at rest one image after the
// stop, 18.2 four images after). A true mirror's light no mover's keeps the short law in motion and settles at rest, as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { hitScope, orthoView, runScope } from './temporalRun.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { REFLECTION_CONSTANTS } from '../../lighting/reflections/constants.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

/** The depth of the mirror, a plane z = 0 facing +z, in the last view. */
const DEPTH = 10
/** The view's words: something moves by itself; the image is still and nothing in it moves by itself. */
const MOVING = 0
const STILL_IMAGE = 3
const STILL = { known: true, shift: [0, 0, 0], moves: false }

interface Run {
  rough?: number
  /** Whether the resolved light is, in part, a mover's (`freshMoves`). */
  fresh?: boolean
  word?: number
  /** Whether the last view stands half a texel off, every history read between texels. */
  moved?: boolean
  /** The history texel: its light (in red), holds, moment, count, depth, mark. */
  texel?: unknown[]
}

/** What the pixel (20, 10) stores, its lobe of roughness `rough` traced a ray a pixel, its resolved light 0.5 in red, its ray's hit 20 m
 *  on and still, the window 0.5 ± 0.1. */
function stored({
  rough = 0,
  fresh = true,
  word = MOVING,
  moved = false,
  texel = [0.45, 1, 0, 11, DEPTH, true],
}: Run): Stored {
  const HISTORY = {}
  return temporalPixelOf(rough, {
    ...runScope(HISTORY, orthoView(moved, DEPTH), word),
    textureLoad: (texture: object) => (texture === HISTORY ? texel : [0, 0, 0, 0]),
    ...hitScope(STILL),
    freshMoves: () => fresh,
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)

/** Half a mirror's roughness as the program declares it (`REFLECTION_CONSTANTS_WGSL`: the nine digits that name the f32 of 0.05,
 *  `0.0500000007`, which the runner reads as that decimal): the f32 the device holds for 0.025, exactly half the device's threshold
 *  as it is exactly half the runner's, its share a half to the bit on both. A roughness of 0.025 written as a double is not half the
 *  runner's threshold: 0.025 / 0.0500000007 lerps to 6.499999923, where the device's f32 lerp gives 6.5. */
const HALF_MIRROR = Number(wgslF32(REFLECTION_CONSTANTS.REFLECTION_MIRROR_ROUGHNESS)) / 2

test('a true mirror’s light that is a mover’s is this image’s alone, its mark kept; a near mirror’s lerped up to the setting’s by its rough share; a rough lobe’s the setting’s', () => {
  const mirror = stored({})
  assert.deepEqual([mirror.count, mirror.mover], [1, true], 'a true mirror')
  near(mirror.light[0]!, 0.5, 'its own image’s light')
  // Roughness 0.025, half a mirror: 1 + 11 · 0.5 = 6.5, where its hit read at rest held the setting's twelve.
  near(stored({ rough: HALF_MIRROR }).count, 6.5, 'a near mirror')
  assert.equal(stored({ rough: 0.2 }).count, 12, 'a rough lobe: its eleven images and this one')
})

test('a true mirror’s light no mover’s keeps the short law in motion and settles at rest', () => {
  const texel = [0.45, 1, 0, 11, DEPTH, false]
  assert.equal(stored({ fresh: false, moved: true, texel }).count, 2, 'in motion')
  assert.equal(stored({ fresh: false, word: STILL_IMAGE, texel }).count, 12, 'at rest')
})

test('the image after a mover stops reads its reflection in a true mirror as at rest: its last pose’s exact image and its own, no leftover of the motion', () => {
  // The last move: the history 0.45 the motion left (the edge's resampled light), this image's 0.5.
  const last = stored({})
  // The next image, still, nothing moving: the history the last move wrote, marked, read at rest.
  const after = stored({
    fresh: false,
    word: STILL_IMAGE,
    texel: [last.light[0], 1, last.moment, last.count, DEPTH, last.mover],
  })
  assert.equal(after.count, 2)
  near(after.light[0]!, 0.5, 'no leftover')
})

test('the images a history holds at most: a mirror’s mover’s light its own image at full resolution, a block of pixels a ray the setting’s whatever its light', () => {
  const most = (rough: number, mover: boolean, block: number[]) =>
    shaderRun<{ temporalMostImages: (rough: number, still: boolean, mover: boolean) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMostImages'],
      { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
    ).temporalMostImages(rough, false, mover)
  assert.equal(most(0, true, [1, 1]), 1)
  assert.equal(most(0, false, [1, 1]), 2, 'the short law')
  assert.equal(most(0, true, [2, 2]), 12, 'a block of 2 × 2 pixels')
  assert.equal(most(Math.fround(0.05), true, [1, 1]), 12, 'the mirror’s roughness')
})
