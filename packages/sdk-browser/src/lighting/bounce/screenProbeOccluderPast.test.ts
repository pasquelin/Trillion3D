// The occlusion's history where its occluders cast it (`temporalWgsl.ts`, `spOccluderPast`, `spShadeOf`): the darkness a van's flank
// casts on the still road moves with the van, so the temporal pass reads the occlusion's history at the point of the road's plane the
// motion of this image's occluders against the road names, with that history's own count, where it read the road's own and every box
// near what moves cut it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const program = temporalShader(1, [4, 2], true, 1)

type History = { texel: number[]; weights: number[]; codes: number[] }
type Past = { history: History; moved: boolean }

/** A ray from the eye at the origin through the pixel `at` of a 64 by 64 image, at the device depth `z` (nearer the larger). */
const worldAt = (at: number[], z: number) => [(at[0]! - 32) / z, (32 - at[1]!) / z, -1 / z]

/** The road's pixel (10, 10) at the device depth a half, its plane level (its normal up): where the pass reads its occlusion's history
 *  for the occluders' motion `occluders` (device coordinates, one in `z` where any set it) and the road's own motion `own`, and the points
 *  it asked the history of. */
function pastOf(occluders: number[], own = [0, 0]) {
  const asked: number[][] = []
  const { spOccluderPast } = shaderRun<{ spOccluderPast: (...args: unknown[]) => Past }>(
    program,
    ['spOccluderPast'],
    {
      sp: { size: [64, 64, 16, 0] },
      reflectionView: {
        radianceViewProj: builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      },
      spOcclusionMotion: () => occluders,
      stillPast: () => [0, 0],
      // Where the camera alone carries the road's point, less where it stood: its own motion.
      spMotionOf: () => ({ ndc: [-own[0]!, -own[1]!], speed: 0, before: [0, 0, 0] }),
      worldAt,
      spReproject: (_pixel: number[], P: number[]): History => {
        asked.push(P)
        return { texel: [20, 20], weights: [1, 0, 0, 0], codes: [0, 0, 0, 0] }
      },
    },
  )
  const s = { lit: true, P: worldAt([10.5, 10.5], 0.5), N: [0, 1, 0], z: 0.5, foliage: false }
  const h = { texel: [10, 10], weights: [1, 0, 0, 0], codes: [0, 0, 0, 0] }
  return { past: spOccluderPast([10, 10], s, 0.5, [10, 10], h), asked }
}

const near = (seen: number[], wanted: number[], what: string) =>
  seen.forEach((v, k) => assert.ok(Math.abs(v - wanted[k]!) < 1e-6, `${what}: ${seen}`))

test('where its occluders moved against the road, the occlusion’s history is read at the point of the road’s plane they cast it from', () => {
  // The van moves a pixel right: the darkness at the pixel was a pixel left of it, on the road (y = 43).
  const right = pastOf([1 / 32, 0, 1])
  assert.equal(right.past.moved, true)
  assert.deepEqual(right.past.history.texel, [20, 20], 'the history of that point')
  near(right.asked[0]!, worldAt([9.5, 10.5], 0.5), 'a pixel left, on the plane')
  // A pixel up the screen (device y up): the darkness was a pixel below, the road's point there met by its view ray. Mutants: the view
  // ray's near point read off the plane (y = 41); the shift taken the other way, or its y not turned to the pixels' (a pixel above).
  const up = pastOf([0, 1 / 32, 1])
  near(up.asked[0]!, [-43 - 86 / 41, 43, -2 - 4 / 41], 'a pixel below, on the plane')
})

test('the road’s own history is read where no occluder set its horizons, where they moved with it, or by less than a sixteenth of a pixel', () => {
  for (const [what, occluders, own] of [
    ['no occluder', [0.5, 0, 0], [0, 0]],
    ['occluders moving with the road', [1 / 32, 0, 1], [1 / 32, 0]],
    ['a thirty-second of a pixel', [1 / 1024, 0, 1], [0, 0]],
  ] as const) {
    const { past, asked } = pastOf([...occluders], [...own])
    assert.equal(past.moved, false, what)
    assert.deepEqual(past.history.texel, [10, 10], what)
    assert.equal(asked.length, 0, what)
  }
})

/** The pass's take of the history `past` (`spShadeOf`), where the last image kept 0.3 over six images, the surface's own 0.8 kept with
 *  `held`, read in time where `reads`. */
function shadeOf(past: Past, held = 1, reads = true) {
  const { spShadeOf } = shaderRun<{
    spShadeOf: (...args: unknown[]) => { occlusion: number[]; images: number }
  }>(program, ['spShadeOf'], {
    spOccluderPast: () => past,
    spKeptOf: (h: History) => ({ occlusion: [0, 1, 0, 0.3], held: h.weights[0] }),
    spHistoryKept: () => [LONGEST, 0, 6, 0],
  })
  return spShadeOf([10, 10], {}, 0.5, [10, 10], {}, { occlusion: [0, 1, 0, 0.8], held }, reads)
}

test('what the pass takes of it: the occlusion there with its images and this one, none where the last image kept nothing there', () => {
  // Mutants: the surface's own occlusion kept where its occluders moved; the history's count not raised by this image.
  const there = { texel: [20, 20], weights: [1, 0, 0, 0], codes: [0, 0, 0, 0] }
  const moved = shadeOf({ history: there, moved: true })
  assert.deepEqual([moved.occlusion[3], moved.images], [0.3, 7], 'its six images and this one')
  const none = shadeOf({ history: { ...there, weights: [0, 0, 0, 0] }, moved: true })
  assert.equal(none.images, 0, 'nothing kept there: the occlusion starts again')
  for (const [what, shade] of [
    ['no occluder moved', shadeOf({ history: there, moved: false })],
    ['no history of the surface', shadeOf({ history: there, moved: true }, 0)],
    ['an occlusion blended in no time', shadeOf({ history: there, moved: true }, 1, false)],
  ] as const)
    assert.deepEqual([shade.occlusion[3], shade.images], [0.8, -1], what)
})

test('the occlusion blends the history its occluders cast with its count, where the light keeps the surface’s own', () => {
  // The road's own history holds 0.8 over the longest count; where the van stood the last image kept 0.3 over three images and this one.
  // This image's search 0.4, its neighbourhood 0.4 ± 0.2. Mutant: the road's own history blended — 0.6, the neighbourhood's edge.
  const pixel = (images: number) =>
    temporalPixel({
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.4],
      hood: [
        [0, 1, 0, 0.4],
        [0.2, 0.2, 0.2, 0.2],
      ],
      kept: { light: [1, 1, 1], occlusion: [0, 1, 0, 0.8], counts: [LONGEST, 0, LONGEST] },
      shade: { occlusion: [0, 1, 0, 0.3], images },
    })
  const cast = pixel(4)
  assert.ok(
    Math.abs(cast.occlusion - (0.3 + 0.1 / 5)) < 3e-3,
    `a fifth of this image's: ${cast.occlusion}`,
  )
  assert.equal(cast.occlusionFrames, 4, 'its own count')
  assert.equal(cast.frames, LONGEST, 'the light keeps the surface’s')
  const fresh = pixel(0)
  assert.ok(
    Math.abs(fresh.occlusion - 0.4) < 3e-3,
    `nothing kept there: this image's ${fresh.occlusion}`,
  )
  assert.equal(fresh.occlusionFrames, 0)
})
