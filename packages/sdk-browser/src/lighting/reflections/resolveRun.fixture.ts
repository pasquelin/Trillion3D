// The stand-ins a run of the resolve (`resolveWgsl.ts`, `resolvePixel`) in JavaScript by `shaderRun` takes, read by the tests of what a
// resolved pixel is told of the movers (`freshMovers.test.ts`, `resolveLeft.test.ts`): the surface and the grid every run reads, the
// scope of a checkerboard and the one of a rough lobe's reconstruction.
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** What every run of the resolve reads: a surface that reflects and traces at each pixel, a grid of 16 × 16 texels with no jitter, each
 *  ray traced at depth 1, the light denoised and made linear as it is, the fresh texels a stand-in the test loads. */
export const RESOLVE_SCOPE = {
  surfaceFlagsAt: () => 0,
  surfaceReflects: () => true,
  reflectionPixelTraces: () => true,
  reflectionGridSize: () => [16, 16],
  reflectionJitter: () => [0, 0],
  reflectionRayTraces: () => true,
  reflectionRayDepth: () => 1,
  reflectionDenoised: (c: number[]) => c,
  reflectionLinear: (c: number[]) => c,
  freshIn: {},
}

/** The scope of a checkerboard (blocks two pixels across, one down, each block's jitter pixel its left one), a true mirror's, which
 *  reconstructs nothing. */
export const CHECKER = {
  surfaceTopAt: () => [0, 0, 1, 0],
  lobeAlpha: () => 0,
  reflectionBlock: () => [2, 1],
  reflectionPickedPixel: (g: number[]) => [g[0]! * 2, g[1]!],
  reflectionDone: () => false,
}

/** The scope of the pixel (5, 5) of a lobe of roughness 0.3 traced a ray a pixel: its reconstruction reads two neighbours, (7, 5) and
 *  (5, 7), each weighing one on its lobe but where `weights` says otherwise; every stage runs but the own rays, which a ray a pixel casts none of. */
export const reconstruction = (weights: Record<string, number> = {}) => ({
  surfaceTopAt: () => [0, 0, 1, 0.3],
  lobeAlpha: () => 0.09,
  reflectionBlock: () => [1, 1],
  reflectionPickedPixel: (g: number[]) => g,
  reflectionDone: (bit: number) => bit !== REFLECTION_COUNTS.REFLECTION_OWN_RAYS,
  reflectionView: {
    spread: [4, 0, 0.5, 0],
    reconstructionScale: 1,
    viewProj: new Mat(Array.from(IDENTITY_MATRIX4)),
    taps: [2, 0, 0, 0],
  },
  reflectingPixelAt: () => ({ P: [0, 0, 0], V: [0, 0, 1], top: 0.3, topN: [0, 0, 1] }),
  reflectionTopLobe: () => ({ lobe: [0, 0, 0, 0.09], across: 0.09 }),
  reflectionFrameOf: () => ({ T: [1, 0, 0], B: [0, 1, 0] }),
  resolveCentreWeight: () => 1,
  reflectionReuseSeed: () => [0, 0],
  reflectionReuseTap: (k: number) => (k === 0 ? [0.5, 0] : [0, 0.5]),
  reflectionReuseWeight: (...args: number[][]) => weights[`${args[5]![0]},${args[5]![1]}`] ?? 1,
})
