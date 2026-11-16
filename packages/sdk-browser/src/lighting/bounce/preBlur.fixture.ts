// The screen probes' pre-blur near what moves (`preBlurWgsl.ts`, `spPreBlur`) run alone in JavaScript (`shaderRun`) on a field the
// tests write (`screenProbePreBlur.test.ts`, `screenProbeNearMovers.test.ts`).
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'

/** The pre-blur alone, at the pixel (32, 32) of a 64 × 64 image of probe tile 16, eight taps over four pixels turned by a quarter: the
 *  pixel reads 0.5 of light and of occlusion, every neighbour `light` where it is read and 0.8 of occlusion, its surface on the pixel's
 *  plane or `lift` above it — and `far` past `reach` pixels from the pixel —; with an `edge`, each neighbour left of the pixel (x under
 *  32) a darkness (no light, the occlusion `edge.left`) and the stop `edge.stop`, else none. */
export const preBlur = (
  lift: number,
  light: number,
  read = 1,
  reach = Infinity,
  far = lift,
  edge?: { stop: number[]; left: number },
) => {
  const dark = (q: number[]) => edge !== undefined && q[0]! < 32
  const { spPreBlur } = shaderRun<{
    spPreBlur: (
      at: number[],
      s: object,
      own: object,
      ownOcclusion: number[],
      occluded: boolean,
      stop: number[],
      radius: number,
      taps: number,
      turn: number,
      cells: boolean,
    ) => {
      light: number[]
      deviation: number[]
      occlusion: number[]
      occlusionDeviation: number[]
      support: number
      count: number
    }
  }>(temporalShader(1, [4, 2], true, 1), ['spPreBlur'], {
    sp: { size: [64, 64, 16, 0] },
    spDepthOf: () => 10,
    spSurfaceAt: (q: number[]) => ({
      lit: true,
      P: [0, Math.hypot(q[0]! - 32, q[1]! - 32) > reach ? far : lift, 0],
      N: [0, 1, 0],
      z: 0.5,
      foliage: false,
    }),
    spFreshOf: (q: number[]) => {
      const seen = dark(q) ? 0 : light
      return { light: [seen, seen, seen, read], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
    },
    spOcclusionTexel: (q: number[]) => [0, 1, 0, dark(q) ? edge!.left : 0.8],
  })
  const own = { light: [0.5, 0.5, 0.5, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
  const s = { lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }
  return spPreBlur([32, 32], s, own, [0, 1, 0, 0.5], true, edge?.stop ?? [0, 0], 4, 8, 0.25, false)
}
