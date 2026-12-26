// `boxSight` of the cut's occlusion (`../shader/occlusionWgsl.ts`), the shipped text run as JavaScript over one box, its pyramid a count of reads.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { DAG_OCCLUSION_WGSL } from '../shader/occlusionWgsl.ts'

/** The constants of the shipped text. */
export const C = wgslConstants(DAG_OCCLUSION_WGSL)
/** The verdicts `boxSight` returns. */
export const [CULLED, SEEN, OCCLUDED] = [0, 1, 2]
/** The placements made since the image before: from this rank on. */
export const BORN_FIRST = 10

/** `boxSight` as the shipped text runs it, over a box that covers pixel centres (`covers`) and that
 *  every pyramid hides (`hidden`), in the cut pass `pass`, under the occlusion word `occlusion`; how
 *  many times a pyramid was read is counted. */
export function sight(at: { w: number; pass: number; occlusion: number; covers?: boolean }) {
  const read = { pyramid: 0 }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    DAG_OCCLUSION_WGSL,
    ['boxSight'],
    {
      ...C,
      cutView: {
        ...{ viewSize: [64, 64], prevSize: [64, 64], viewProj: 0, prevViewProj: 0 },
        ...{ depthMap: [0, 0], prevDepthMap: [0, 0], occlusion: at.occlusion },
        bornFirst: BORN_FIRST,
      },
      deformReach: 0,
      poseNow: () => 0,
      poseBefore: () => 0,
      clipBox: () => ({ lo: [0, 0, 0], hi: [1, 1, 0.5], crossesNear: false, inside: true }),
      centreRect: () => [0, 0, 1, 1],
      coversCentre: () => at.covers ?? true,
      pyramidShows: () => (read.pyramid++, false),
      cutPass: () => at.pass,
    },
  )
  return { verdict: run.boxSight([0, 0, 0], [1, 1, 1], at.w), read }
}
