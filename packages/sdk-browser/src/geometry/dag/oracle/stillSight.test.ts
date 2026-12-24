// A still view's cut (`OCCLUSION_STILL`, `../shader/occlusionWgsl.ts`), its shipped text run as JavaScript: a box that passed the
// frustum is seen whatever pixel centres it covers — a jitter moves the centres by half a pixel, and a cut that stands for every
// image of the still view (`../cutStands.ts`) must keep a cluster small enough to fall between two centres on one image and cover one
// on the next —; no pyramid is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { DAG_OCCLUSION_WGSL, OCCLUSION_STILL } from '../shader/occlusionWgsl.ts'

const C = wgslConstants(DAG_OCCLUSION_WGSL)
const [CULLED, SEEN] = [0, 1]

/** `boxSight` over a box that covers no pixel centre, under the occlusion word `occlusion`. */
function sightBetweenCentres(occlusion: number) {
  const read = { pyramid: 0 }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    DAG_OCCLUSION_WGSL,
    ['boxSight'],
    {
      ...C,
      cutView: {
        ...{ viewSize: [64, 64], prevSize: [64, 64], viewProj: 0, prevViewProj: 0 },
        ...{ depthMap: [0, 0], prevDepthMap: [0, 0], occlusion },
        bornFirst: 1000,
      },
      deformReach: 0,
      poseNow: () => 0,
      poseBefore: () => 0,
      clipBox: () => ({ lo: [0, 0, 0], hi: [0.2, 0.2, 0.5], crossesNear: false, inside: true }),
      centreRect: () => [1, 1, 0, 0],
      coversCentre: () => false,
      pyramidShows: () => (read.pyramid++, false),
      cutPass: () => C.CUT_MAIN,
    },
  )
  return { verdict: run.boxSight([0, 0, 0], [1, 1, 1], 3), read }
}

// Mutant: the still word not read in `boxSight`, red: the box between two centres culled.
test('a still view keeps a box that covers no pixel centre on this image; a cut in one pass culls it', () => {
  assert.equal(sightBetweenCentres(0).verdict, CULLED, 'one pass: the pixel centres cull')
  const still = sightBetweenCentres(OCCLUSION_STILL)
  assert.equal(still.verdict, SEEN, 'a still view: seen')
  assert.equal(still.read.pyramid, 0)
})
