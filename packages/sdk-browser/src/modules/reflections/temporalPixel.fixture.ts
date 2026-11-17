// The reflections' accumulation of one pixel (`temporalPixel`, run in JavaScript by `shaderRun`) on a surface the tests write: the
// colour space and the store taken as they are — its rounding by chance into halves aside (`temporalStored.test.ts` holds it) —, so
// that what the pixel writes is its light and the images it counts; a restart's rays tell no spread unless the scope says one.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

type Vec2 = [number, number]

/** What a pixel stores (`historyPack`): its light, the second moment of its luminance, the images its history counts, whether
 *  what it reflected moves by itself and the images in a row it stood settled. */
export interface Stored {
  light: number[]
  moment: number
  count: number
  mover: boolean
  settled: number
}

/** What the pixel (20, 10) of the surface `layer` (the opaque one by default) stores, its resolved light (0.5, 0.25, 0.125), its
 *  point the origin with the eye along +z, the lobe it traces of roughness `rough` as the material gives it (biased by the view's
 *  `lobe.w` as it is traced); `scope` names the rest the test asks for (the view's words, whether the accumulation runs, the
 *  histories). The colour space is the identity, luminance the red, the denoiser's space linear light (no tone scale). */
export const temporalPixelOf = (rough: number, scope: object, layer = 0) =>
  shaderRun<{ temporalPixel: (coord: Vec2, local: Vec2, layer: number) => Stored }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['temporalPixel'],
    {
      temporalShare: () => [0.5, 0.25, 0.125, 1],
      fromYcocg: (c: number[]) => c,
      toYcocg: (c: number[]) => c,
      luminance: (c: number[]) => c[0],
      surfaceFlagsAt: () => 0,
      surfaceTopRawAt: () => [0, 0, 1, rough],
      surfacePointAt: () => [0, 0, 0],
      viewToEye: () => [0, 0, 1],
      surfaceLinearDepth: () => 1,
      reflectionLinear: (c: number[]) => c,
      reflectionToneScale: () => 0,
      makeFinite3: (c: number[]) => c,
      makeFinite: (x: number) => x,
      temporalStored: (c: number[]) => c,
      // The rays round a restarted pixel tell no spread unless the test says one (`temporalSeed.test.ts` holds it).
      temporalRaysSpread: () => 0,
      historyPack: (
        light: number[],
        _d: number,
        moment: number,
        count: number,
        mover: boolean,
        settled: number,
      ) => ({
        light,
        moment,
        count,
        mover,
        settled,
      }),
      ...scope,
    },
  ).temporalPixel([20, 10], [0, 0], layer)
