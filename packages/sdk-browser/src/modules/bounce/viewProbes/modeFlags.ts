import { flagIf } from '../../../../../math/src/scalar/bits.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { VIEW_PROBE_FLAGS as F } from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/** What an image tells its kernels beside its settings and its probes' shapes: its rank, and what
 *  this image has to read. */
export interface ViewProbeImage {
  /** The view's frame index, the image's stochastic phase (`stochasticPhase`): its ray directions' turn, its noise, which a fixed index
   *  may move for some of the passes (`createViewProbeParams`). It advances on every image drawn. */
  frame: number
  /** The images the view has cast since its history began (`followHistory`), whatever its noise's clock does — frozen, begun again —: which
   *  tiles take their turn, where a probe is traced once in a period. */
  cast: number
  /** The index the rays of a probe traced once in a period go through their directions and their noise by: `cast`, or zero where the
   *  page freezes the images' sequences. */
  sequence: number
  /** The last image's history is there to read (its view-projection is the one the reflection's radiance holds). */
  history: boolean
  /** The screen is traced (the depth and the last lit image are there). */
  screen: boolean
  /** The probe cache exists (the world's probes' maps), and the view reads it: `viewProbeCache` over a level that casts. */
  cache: boolean
  /** The surfaces' vectors of this image are there to read (the velocity stage drew them). */
  velocity: boolean
  /** The inverse of the view-projection the last lit image was drawn with, 16 elements. */
  previousInverse: ArrayLike<number>
  /** The relative thickness the screen trace gives a surface, times the projection's depth scale
   *  (`screenRelativeThickness`). */
  relativeThickness: number
  /** The projection's depth scale: 1 under a perspective, a power of ten under an orthographic projection (`screenRelativeThickness` of a relative thickness of one), which the slope tolerance of the near occlusion's rays is scaled by. */
  depthThicknessScale: number
  /** The relative thickness the history-depth test gives a hit, times the projection's depth scale likewise (`screenRelativeThickness`). */
  historyThickness: number
  /** Whether the trace's march goes down to the full-resolution depth (`hizFullResDepth`). */
  fullResDepth: boolean
  /** The share of the sky light that leaks onto the surfaces the rays find, by channel: the leaking times its tint, which the reflections' resolved settings hold (`ReflectionSettings.skylightLeakColor`). */
  skylightLeak: readonly [number, number, number]
  /** The roughness past which the rough specular of a pixel with backface diffuse light is the diffuse light over pi: the setting's, else the reflections' level's row
   *  (`ReflectionSettings.maxRoughnessEvaluateFoliage`). */
  roughSpecularFoliage: number
  /** A placement's pose moved since the poses the last drawn frame drew were kept (`GpuSelection.posesMoving`): the placement a ray's hit met has a speed to measure; else it has none. */
  posesMoving: boolean
  /** The movers' list was listed this image (`../../movers/moverList.ts`: a pose moved, the cut has its tables, the listing's kernels made — where the
   *  rays are cast through the triangles): what the rays past their reach are traced through (`SP_FLAG_MOVERS`). */
  movers?: boolean
  /** The eye the poses of a hit's placement are taken at, three doubles (`stHitVelocity`): the camera's. */
  eye: ArrayLike<number>
  /** The light is kept unrounded to the 11-11-10 floats' precision (`lightDataPacking` is not `r11g11b10`): the filtered radiance keeps what the half floats of its texture hold. */
  exactLight: boolean
  /** The rays the screen left are cast through the scene's triangles this image (`TracedSceneGroups`), the scene trace the lighting made for it
   *  (`SceneRays`) held, not marched through the world field. */
  rays?: SceneRays
  /** The mode word of the hit shading (`hitLightWord`) that lights those rays' hits where they stand, in place of the imprints' light: none (zero) where the rays are lit from the imprints. */
  hitLight?: number
  /** The exposure the CPU knows for this view's image (`PreExposure.exposure`), which the hit shading's lights are strengthened under (1 when absent). */
  exposure?: number
  /** The change of the pre-exposure since the last image (`exposureChange`), which the light the probes keep from it — their pixels' history, their
   *  last filtered radiance — is multiplied by to be this image's: every light of their chain is kept pre-exposed (1 when absent). */
  historyExposure?: number
  /** The view of the history's frames is drawn (`'view-probe-history-frames'`): every lit pixel's words are set aside and the lighting
   *  is given its counts in their place (`spHistoryFramesWord`), its history left as it is. */
  historyView?: boolean
  /** The young history's filtered words are held (`admitYoungWords`): the temporal pass sets young pixels aside for its filter; none while
   *  the budget refuses them, and the probes are then drawn without the young history's filter (the occlusion keeps its own count). */
  youngHistory?: boolean
  /** The image is drawn at the jitter's first phase (the temporal pass's `sample` zero, the one a still view is held on), or at none (no
   *  temporal pass): the uniform probes take their own pixels' surfaces (`spStayingPixel`). */
  canonicalJitter?: boolean
}

/** The mode word's flags of an image at `settings`: each bit its meaning (`VIEW_PROBE_FLAGS`). */
export function viewProbeFlags(settings: ViewProbeSettings, image: ViewProbeImage) {
  const { values } = settings
  const sampled = values.viewProbeImportanceSampling
  return (
    flagIf(image.screen && values.viewProbeScreenTraces, F.screenTraces) |
    flagIf(sampled, F.importance) |
    flagIf(sampled && settings.importanceLighting, F.importanceLighting) |
    flagIf(sampled && image.history && values.viewProbeRadianceHistory, F.radianceHistory) |
    flagIf(image.history && values.viewProbeTemporal, F.temporal) |
    flagIf(image.cache, F.cache) |
    flagIf(settings.irradianceFormat === 'octahedral', F.octahedral) |
    flagIf(settings.occlusion, F.occlusion) |
    flagIf(values.viewProbeSceneTraces, F.sceneTraces) |
    flagIf(image.history && image.velocity, F.velocity) |
    flagIf(values.viewProbeDisocclusionMaxFrames > 0, F.disocclusion) |
    flagIf(values.viewProbeOcclusionTemporal, F.occlusionTemporal) |
    flagIf(image.fullResDepth, F.fullResDepth) |
    flagIf(values.viewProbeSkipFoliageHits, F.skipFoliageHits) |
    flagIf(values.viewProbeSkipHairHits, F.skipHairHits) |
    flagIf(values.viewProbeSkipUnlitHits, F.skipUnlitHits) |
    flagIf(image.cache && settings.cache.skyVisibility, F.cacheSky) |
    flagIf(settings.backfaceDiffuse, F.backfaceDiffuse) |
    flagIf(values.viewProbeNearOcclusionApplyDuringIntegration, F.occlusionInIntegration) |
    flagIf(values.viewProbeMaterialAO, F.materialAo) |
    flagIf(image.posesMoving, F.posesMoving) |
    flagIf(image.exactLight, F.exactLight) |
    flagIf(values.viewProbeDebugForceTracesMoving, F.forceMoving) |
    flagIf(!!image.historyView, F.historyView) |
    flagIf(!!image.youngHistory, F.youngHistory) |
    flagIf(!!image.canonicalJitter, F.canonicalJitter) |
    flagIf(!!image.movers, F.movers)
  )
}
