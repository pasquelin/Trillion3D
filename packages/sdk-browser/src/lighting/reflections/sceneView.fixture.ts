// The views of a still view the reflection's shipped WGSL runs over in its tests
// (`reflectionRunner`, `scene.fixture.ts`): the reflection's view uniform, every field of its
// layout as the engine writes it for a view whose lit image is the depth's own, and the deferred
// lighting's.
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { REFLECTION_VIEW_AT } from '../rays/view/viewLayout.ts'
import {
  eyeToPixelSpread,
  screenRelativeThickness,
  screenSlabInto,
} from '../../visibility/hiz/gpu/screenSlab.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { hitLightWord } from '../rays/hit/constants.ts'
import { hitLightFlags } from './viewWrite.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { imagesToForget } from '../bounce/screen/historyReady.ts'

/** The reflection's view uniform, its fields the layout's (`REFLECTION_VIEW_AT`): its matrices
 *  as the run reads them, every other field four numbers; the tests write them. */
type ReflectionView = {
  -readonly [F in keyof typeof REFLECTION_VIEW_AT]: F extends
    'viewProj' | 'radianceViewProj' | 'radianceInverse'
    ? Mat
    : F extends
          | 'thickness'
          | 'historyThickness'
          | 'reconstructionScale'
          | 'eyeSpread'
          | 'firstPersonMinimum'
          | 'fieldReach'
          | 'fieldVoxel'
          | 'fieldSlope'
          | 'forgetImages'
          | 'imprintLeast'
          | 'imprintLeastSide'
          | 'image'
      ? number
      : number[]
}
/** The views of a still view: the reflection's own (`ReflectionView`, its lit image the
 *  depth's own) and the deferred lighting's (the pixel's world point, the eye, the drawn size). */
export type Views = { reflectionView: ReflectionView; view: object }
export function viewOf(
  m: Iterable<number>,
  inverse: Iterable<number>,
  eye: number[],
  size: number[],
): Views {
  const trace = defaultReflections(),
    { block, blockY } = trace
  const slab = [0, 0, 0, 0]
  screenSlabInto(slab, 0, [...m], size[1], eye)
  return {
    reflectionView: {
      viewProj: new Mat([...m]),
      radianceViewProj: new Mat([...m]),
      radiance: [size[0], size[1], 0, 1],
      slab,
      thickness: screenRelativeThickness([...m], trace.relativeThickness),
      historyThickness: screenRelativeThickness([...m], trace.historyDepthThickness),
      reconstructionScale: trace.reconstructionRoughnessScale,
      fieldReach: 0,
      eyeSpread: eyeToPixelSpread([...m], size[1]),
      traced: [1, 0, 0, 0],
      front: [0, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      jitter: [0, 0, 0, 0],
      grid: [Math.ceil(size[0] / block), Math.ceil(size[1] / blockY), block, blockY],
      scene: [
        trace.screenSteps,
        trace.distantSteps,
        REFLECTION_COUNTS.REFLECTION_SCREEN_TRACES | REFLECTION_COUNTS.REFLECTION_SCENE_COLOR,
        0,
      ],
      reach: [
        trace.surfaceBias,
        trace.distantDistance,
        trace.maxRoughnessFoliage,
        trace.bilateralDepthScale,
      ],
      march: [
        trace.relativeThickness,
        trace.distantTolerance,
        trace.distantOffsetBias,
        trace.traceDistance,
      ],
      // The lit image reads as the texel it is read at (`reflectionRunner`): no ceiling on its
      // "colours".
      light: [
        Number.MAX_VALUE,
        trace.sampleDepthThickness,
        trace.sampleFacing,
        trace.fogSkyDistance,
      ],
      denoise: [trace.historyFrames, trace.clampScale, trace.historyDistance, trace.tonemapRange],
      spread: [
        trace.reconstructionRadius,
        trace.bilateralRadius,
        trace.reconstructionMinWeight,
        trace.disocclusionFrames,
      ],
      lobe: [trace.maxRoughness, trace.roughnessFade, trace.samplingBias, trace.smoothBias],
      taps: [trace.reconstructionSamples, trace.bilateralSamples, 0, 0],
      leak: [...trace.skylightLeakColor, trace.skylightLeakAlbedo],
      hardware: [trace.hardwareBias, trace.hardwareNormalBias, trace.hardwarePullbackBias, 0],
      firstPerson: [0, 0, 0, 0],
      firstPersonMinimum: trace.firstPersonMinimumHitDistance,
      // No band of the distance fields: the meshes' fields stage meets no surface by it.
      fieldVoxel: 0,
      fieldSlope: 0,
      cache: [
        trace.probeCacheMinRoughness,
        trace.probeCacheMaxRoughness,
        trace.probeCacheFade,
        trace.probeCacheRadiusScale,
      ],
      cacheTrace: [
        trace.probeCacheMaxDistance,
        trace.probeCacheMinDistance,
        trace.probeCacheStochastic ? 1 : 0,
        0,
      ],
      translucent: [
        trace.translucencyScreenQuality,
        trace.translucencyCache ? 1 : 0,
        hitLightFlags(trace.hit),
        hitLightWord(trace.hit),
      ],
      // The lit image is the depth's own: the inverse of its view-projection is the view's.
      radianceInverse: new Mat([...inverse]),
      // No background said: black, as the engine writes it (`stageJitters`).
      background: [0, 0, 0, 0],
      forgetImages: imagesToForget(trace.historyFrames),
      imprintLeast: 0,
      imprintLeastSide: 0,
      image: 0,
    },
    view: {
      inverseViewProjection: new Mat([...inverse]),
      camera: eye,
      viewport: [size[0], size[1], 0, 0],
    },
  }
}
