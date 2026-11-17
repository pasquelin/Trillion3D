// A pixel whose light is its own ray's alone (`resolvedOwn`, the resolve's `resolveOwnRay`) as the accumulation and the last filter hold it, run
// in JavaScript by `shaderRun`: as a pixel of a block of one — no reconstructed sample (`temporalReconstructed`), the short law of its history
// (`temporalMostImages`, `bilateralShare`) —, its resolved texel read by the last filter only where the block's law finds its history young, and
// once. A reconstructed sample is told against the pixel its block's ray was cast from, held to the viewport.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
import { filtered, history } from './bilateralTop.fixture.ts'

/** A resolved texel whose light is its own ray's, and one blended from the grid's rays. */
const OWN = [0x80000000, 0]
const BLENDED = [0, 0]
/** The view's words the laws read: a history of 12 images at most, a filter of 4 taps at least and 2 disocclusion images. */
const VIEW = { denoise: [12, 1, 0.03, 10], spread: [8, 8, 0, 2], taps: [5, 4, 1024, 0] }

/** The accumulation's reads over blocks of `block` in a viewport of `viewport`, each block's jitter pixel `jitter`. */
const temporal = (block: number[], viewport = [64, 32], jitter = [0, 0]) =>
  shaderRun<{
    temporalReconstructed: (coord: number[], resolved: number[]) => boolean
    temporalMostImages: (rough: number, still: boolean, mover: boolean, own: boolean) => number
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalReconstructed', 'temporalMostImages'], {
    reflectionBlock: () => block,
    reflectionJitter: () => jitter,
    reflectionViewport: () => viewport,
    reflectionView: VIEW,
  })

// Mutants: the own ray's bit not read — the pixel's window twice as wide and its fresh light slowed, its history the setting's twelve images.
test('a pixel whose light is its own ray’s is no reconstructed sample, and a true mirror’s history holds the short law’s two images, as at a ray a pixel', () => {
  const blocks = temporal([2, 2])
  assert.equal(blocks.temporalReconstructed([5, 5], BLENDED), true, 'not its block’s jitter pixel')
  assert.equal(blocks.temporalReconstructed([5, 5], OWN), false, 'its own ray')
  assert.equal(blocks.temporalReconstructed([4, 4], BLENDED), false, 'the jitter pixel')
  assert.equal(blocks.temporalMostImages(0, false, false, false), 12, 'a block’s law')
  assert.equal(blocks.temporalMostImages(0, false, false, true), 2, 'its own ray: the short law')
  assert.equal(temporal([1, 1]).temporalMostImages(0, false, false, false), 2, 'a ray a pixel')
})

// Mutant: the pixel compared with its block's jitter pixel, not with the one its ray was cast from (the last column of an odd width, whose
// jitter pixel lies past the viewport, read as a reconstructed sample: its window twice as wide, its fresh light slowed).
test('the last column of an odd width casts its block’s ray from the pixel the viewport holds it to: no reconstructed sample', () => {
  // Blocks of 2 × 2 over 7 pixels across, the jitter on each block's second column: block 3's (7, 0) held to (6, 0).
  const odd = temporal([2, 2], [7, 8], [1, 0])
  assert.equal(odd.temporalReconstructed([6, 0], BLENDED), false, 'the held pixel cast the ray')
  assert.equal(odd.temporalReconstructed([4, 0], BLENDED), true, 'block 2’s first column')
  assert.equal(odd.temporalReconstructed([5, 0], BLENDED), false, 'block 2’s jitter pixel')
})

/** How young the last filter finds a history of `frames` images of a true mirror's lobe at the pixel (5, 5), blocks of `block`, its resolved
 *  texel `resolved`; and how many times it read that texel. */
function share(frames: number, resolved: number[], block = [2, 2]) {
  const RESOLVED = {}
  let reads = 0
  const [young] = shaderRun<{
    bilateralShare: (coord: number[], rough: number, frames: number, noisy: boolean) => number[]
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['bilateralShare'], {
    reflectionBlock: () => block,
    reflectionView: VIEW,
    temporalIn: RESOLVED,
    textureLoad: (texture: object) => (texture === RESOLVED && reads++, resolved),
  }).bilateralShare([5, 5], 0, frames, false)
  return { young, reads }
}

// Mutants: the own ray's bit not read (its history young against twelve images, filtered); the resolved texel read for every pixel.
test('the last filter holds a pixel whose light is its own ray’s to the short law, reading its resolved texel only where the block’s law finds it young', () => {
  // Three images of twelve: a quarter young; of two, none.
  assert.deepEqual(share(3, BLENDED), { young: 0.75, reads: 1 })
  assert.deepEqual(share(3, OWN), { young: 0, reads: 1 })
  assert.deepEqual(share(12, OWN), { young: 0, reads: 0 }, 'settled by the block’s law: unread')
  assert.deepEqual(share(3, OWN, [1, 1]), { young: 0, reads: 0 }, 'a ray a pixel: not read')
})

// Mutant: the filter's footprint reading the resolved texel again for its hit.
test('a young pixel of a block filtered by its lobe’s footprint reads its resolved texel once: its hit handed from the law to the footprint', () => {
  // A lobe of 0.2, three images of twelve: young by the block's law, filtered over its footprint.
  const young = { own: history(0.5, 0, 3), other: history(0.5, 0, 12), rough: 0.2 }
  const once: number[][] = []
  filtered({ ...young, block: [2, 2], fresh: once })
  assert.deepEqual(once, [[32, 16]])
  // A ray a pixel: the law reads none, the footprint its one.
  const full: number[][] = []
  filtered({ ...young, fresh: full })
  assert.deepEqual(full, [[32, 16]])
})
