import { flagIf } from '../../../../math/src/scalar/bits.ts'
import { copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import {
  eyeToPixelSpread,
  screenDepthDigits,
  screenSlabInto,
} from '../../visibility/hiz/gpu/screenSlab.ts'
import { screenTraceable, type HeldImage } from './litImage.ts'
import { REFLECTION_VIEW_AT, REFLECTION_VIEW_WORDS } from '../rays/view/viewLayout.ts'
import { usedAxis } from './grids.ts'
import { CENTIMETRES_PER_METRE } from '../../../../sdk-core/src/page/format.ts'
import type { SceneRays } from '../surfaceAtlas/lighting/surfaceLighting.ts'
import { HIT_LIGHT, hitLightWord } from '../rays/hit/constants.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { REFLECTION_COUNTS, REFLECTION_NOISE_TURNS } from './constants.ts'
import { imagesToForget } from '../bounce/screen/historyReady.ts'

/** The frames the noise of the view repeats over. */
const NOISE_FRAMES = REFLECTION_NOISE_TURNS

/** What an image tells its reflection view (`createReflectionViewWriter`). */
export type ReflectionFrame = {
  /** The render view-projection the depth was drawn with, jitter included. */
  viewProjection: ArrayLike<number>
  /** The eye, in the world the view-projection takes (`screenSlabInto`). */
  eye: ArrayLike<number>
  /** The drawn size. */
  size: readonly [number, number]
  /** Whether the depth pyramid holds this image's whole depth. */
  depthDrawn: boolean
  /** Whether the view was cut since the image the lit image was drawn in: nothing of it describes this image, the screen is not traced
   *  and no history is read (`ReflectionView.traced.x`). */
  historyCut?: boolean
  /** Whether the depth the last image kept (`ReflectionView.traced.y`) is that of the lit image held: a screen hit's depth in the last
   *  image is read there, else in this image's. */
  depthKept?: boolean
  /** Whether this image's trace answers the transparents' front surface (`frontLayer.ts`). */
  front?: boolean
  /** The reflections' turn (`ReflectionView.temporal`). */
  turn?: number
  /** The reflections' rank of the image, one more every image they stage (`stageReflectionImage`). */
  image?: number
  /** The engine's index of the frame, which the noise of the view turns with (`ReflectionView.temporal`: `y` modulo eight, `z` as it is): zero when absent. */
  frameIndex?: number
  /** Whether the temporal anti-aliasing averages the image: where it does not, nor either layer accumulates its rays, the noise of
   *  `ReflectionView.temporal.y` stands still, as it would glitter. It does when absent. */
  imageAveraged?: boolean
  /** Whether the image is still — its camera where it stood, nothing in it moved — as the velocity stage measured it (`imageStill`,
   *  `ReflectionView.temporal.w`'s lowest bit): not when absent. */
  still?: boolean
  /** Whether something in the image moves by itself — a placement, a deformation, an offset that reads a clock — as the velocity
   *  stage measured it (`imageMovers`; `ReflectionView.temporal.w`'s second bit set where nothing does): it may when absent. */
  movers?: boolean
  /** Whether a see-through surface moves by itself — a transparent item's pose, its deformation or its offset — as the velocity
   *  stage measured it (`layerMovers`; `ReflectionView.temporal.w`'s third bit set where none does, whatever else moves, the
   *  transparents' front surface then moving by the camera alone): it may when absent. */
  layerMovers?: boolean
  /** Whether the layers' motion the last image drew is, at each pixel of this one, the motion of its own the layer covering it drew
   *  (`layersOwnMotion`; `ReflectionView.temporal.w`'s fourth bit, which the accumulation tells the front surface's stillness by,
   *  pixel by pixel, `frontStillAt`): none when absent. */
  layersOwn?: boolean
  /** Whether the movers' list holds this image's movers, made before the trace reads it (`moverListRun`; `ReflectionView.temporal.w`'s fifth
   *  bit, `reflectionMoversListed`, by which the meshes' fields stage tells a mover's light and the accumulation whether the mover a marked
   *  history reflected moved, `temporalMoverMoved`): none when absent, and nothing of it is read. */
  moversListed?: boolean
  /** Whether something moved this image that no list holds — the list's kernels compile, or the image keeps no history —, the sixth bit: what was read before may be late (`reflectionMoversMissed`).
   *  Not when absent. */
  moversUnlisted?: boolean
  /** The jitter the view-projection carries, in device units (`ReflectionView.jitter`): none when absent. */
  jitter?: readonly [number, number]
  /** The intensity the probes hold a ray to, in a view that reflects its environment without a ray (`ViewOverrides.environment`;
   *  `ReflectionView.taps.w`): zero when absent. */
  maxRay?: number
  /** The centimetres a texel of an imprint may lie from the point a ray through the scene's triangles hit (`ReflectionView.hardware.w`, the surface atlas's
   *  sampling depth bias of the scene trace the image hands out, `SceneRays`): zero when absent. */
  imprintDepthBias?: number
  /** The least size an object holds an imprint at (`SceneRays.imprintLeast`), centimetres. */
  imprintLeast?: SceneRays['imprintLeast']
  /** Whether the view of the stages is drawn (`'reflection-stages'`, `REFLECTION_STAGE_VIEW` in both layers' flags, `stageViewWgsl.ts`): each
   *  stage writes its colour in place of its ray's light. Not when absent. */
  stageView?: boolean
  /** Whether the hit shading does not run in this image although its settings ask for it (its kernels are still compiling): the view then tells the scene stage so, and it meets the translucent surfaces no more than it lights. */
  hitUnlit?: boolean
  /** Whether this image's triangles stage runs (its program compiled, the scene's rays made: `hardwareReflections`; the opaque layer's
   *  `REFLECTION_SCENE_TRIANGLES`): the sharp rays then go to it whole. Not when absent. */
  sceneTriangles?: boolean
  /** Whether this image casts the own rays of the pixels of the blocks on an outline (their kernels compiled, `ownRaysRun`; the opaque layer's
   *  `REFLECTION_OWN_RAYS`), which the resolve reads only then. Not when absent. */
  ownRays?: boolean
  /** The sphere that holds the stand-ins of the first-person objects (`ReflectionView.firstPerson`, `firstPersonBounds.ts`): its centre in the world, then its radius; none
   *  when absent or its radius is 0. */
  firstPerson?: ArrayLike<number>
  /** The metres from the eye along an axis a ray through the fields can meet a surface the imprints light (`litFieldReach`): a screen hit on a surface the fields hold within them is the scene trace's (`ReflectionView.fieldReach`); none when absent. */
  fieldReach?: number
  /** The world's background as scene radiance, `rgb`, where no sky is drawn (`ReflectionView.background`): what a ray that meets no surface reaches
   *  where no sky light shines; black when absent. */
  background?: ArrayLike<number>
  /** The half voxel of the global field's finest clipmap, metres, and the half voxel of the clipmap that holds a point at most per metre of its distance
   *  from the eye (`fieldBandOf`, `ReflectionView.fieldVoxel`, `fieldSlope`): the meshes' fields stage traces a ray through the band they make over its
   *  surface for a hit; none when absent. */
  fieldBand?: readonly [number, number]
  /** What a ray may spend and which of its stages run (`reflectionOptions.ts`): the settings' defaults when absent. */
  settings?: ReflectionSettings
  /** The pre-exposure this image's light is written multiplied by: the ceiling of a ray's radiance, in the display's white, is divided by it,
   *  and the lit image that is held keeps it, the next image dividing the light it reads by it (1 when absent). */
  preExposure?: number
  /** The exposure the CPU knows for this image (`PreExposure.exposure`, this view's own): the hit shading's lights are strengthened under it (`ReflectionView.radiance.z`, 1 when absent). */
  exposure?: number
}

/** The flags of what a trace does (`ReflectionView.scene.z`): each bit of `REFLECTION_COUNTS` its setting's, the switches a layer's flags differ in — its three denoising passes and its two traces — given;
 *  the front layer's (`scene.w`) take them from `frontTemporal` and the four after it. */
function flagsOf(
  trace: ReflectionSettings,
  temporal: boolean,
  reconstruction: boolean,
  bilateral: boolean,
  sceneTraces: boolean,
  distantTraces: boolean,
) {
  return (
    flagIf(sceneTraces, REFLECTION_COUNTS.REFLECTION_SCENE_TRACES) |
    flagIf(distantTraces, REFLECTION_COUNTS.REFLECTION_DISTANT_TRACES) |
    flagIf(trace.screenTraces, REFLECTION_COUNTS.REFLECTION_SCREEN_TRACES) |
    flagIf(temporal, REFLECTION_COUNTS.REFLECTION_TEMPORAL) |
    flagIf(reconstruction, REFLECTION_COUNTS.REFLECTION_RECONSTRUCTION) |
    flagIf(bilateral, REFLECTION_COUNTS.REFLECTION_BILATERAL) |
    flagIf(trace.sampleSceneColor, REFLECTION_COUNTS.REFLECTION_SCENE_COLOR) |
    flagIf(trace.heightFog, REFLECTION_COUNTS.REFLECTION_HEIGHT_FOG) |
    flagIf(trace.hiResSurface, REFLECTION_COUNTS.REFLECTION_HI_RES_SURFACE)
  )
}

/** The words of a lane of the staged view, as unsigned integers. */
const lanesOf = (staged: Float32Array, field: keyof typeof REFLECTION_VIEW_AT) =>
  new Uint32Array(staged.buffer, REFLECTION_VIEW_AT[field] * 4, 4)

/** Four floats at the lane `field` of the staged view `staged`. */
function putLane(
  staged: Float32Array,
  field: keyof typeof REFLECTION_VIEW_AT,
  x: number,
  y: number,
  z: number,
  w: number,
) {
  const at = REFLECTION_VIEW_AT[field]
  staged[at] = x
  staged[at + 1] = y
  staged[at + 2] = z
  staged[at + 3] = w
}

/** The float lanes of what a ray may spend and do (`reach` to `cacheTrace`), `t` the trace's settings. */
function putTraceLanes(
  staged: Float32Array,
  t: ReflectionSettings,
  imprintDepthBias: number,
  preExposure: number,
) {
  putLane(
    staged,
    'reach',
    t.surfaceBias,
    t.distantDistance,
    t.maxRoughnessFoliage,
    t.bilateralDepthScale,
  )
  putLane(
    staged,
    'march',
    t.relativeThickness,
    t.distantTolerance,
    t.distantOffsetBias,
    t.traceDistance,
  )
  putLane(
    staged,
    'light',
    t.maxRayIntensity / preExposure,
    t.sampleDepthThickness,
    t.sampleFacing,
    t.fogSkyDistance,
  )
  putLane(staged, 'denoise', t.historyFrames, t.clampScale, t.historyDistance, t.tonemapRange)
  staged[REFLECTION_VIEW_AT.forgetImages] = imagesToForget(t.historyFrames)
  putLane(
    staged,
    'spread',
    t.reconstructionRadius,
    t.bilateralRadius,
    t.reconstructionMinWeight,
    t.disocclusionFrames,
  )
  putLane(staged, 'lobe', t.maxRoughness, t.roughnessFade, t.samplingBias, t.smoothBias)
  putLane(
    staged,
    'leak',
    t.skylightLeakColor[0],
    t.skylightLeakColor[1],
    t.skylightLeakColor[2],
    t.skylightLeakAlbedo,
  )
  putLane(
    staged,
    'hardware',
    t.hardwareBias,
    t.hardwareNormalBias,
    t.hardwarePullbackBias,
    imprintDepthBias,
  )
  putLane(
    staged,
    'cache',
    t.probeCacheMinRoughness,
    t.probeCacheMaxRoughness,
    t.probeCacheFade,
    t.probeCacheRadiusScale,
  )
  putLane(
    staged,
    'cacheTrace',
    t.probeCacheMaxDistance,
    t.probeCacheMinDistance,
    t.probeCacheStochastic ? 1 : 0,
    0,
  )
}

/** @internal `ReflectionView.translucent.z`: the hit shading runs (`HIT_LIGHT.on`) and lights every hit (`HIT_LIGHT.forced`). */
export const hitLightFlags = (hit: ReflectionSettings['hit']) =>
  (hit.on ? HIT_LIGHT.on : 0) | (hit.forced ? HIT_LIGHT.forced : 0)

/**
 * The writer of what a ray may spend and which of its stages run into the staged view `staged`
 * (`ReflectionView.grid`, `.scene`, `.reach`, `.march`, `.light`, `.denoise`, `.spread`, `.lobe`, `.taps`):
 * the lanes of `trace`, the grid's extent over a view of `size` pixels. Nothing is allocated by a call.
 */
function createTraceWriter(staged: Float32Array) {
  const [grid, scene, taps, frontLanes, translucent] = (
    ['grid', 'scene', 'taps', 'front', 'translucent'] as const
  ).map((field) => lanesOf(staged, field))
  return (
    trace: ReflectionSettings,
    size: readonly [number, number],
    imprintDepthBias: number,
    preExposure: number,
    hitUnlit: boolean,
  ) => {
    // The grid holds the finer of the two layers' blocks along each axis; each layer reads its own (`reflectionBlock`).
    grid[0] = usedAxis(size[0], trace.block, trace.frontBlock[0])
    grid[1] = usedAxis(size[1], trace.blockY, trace.frontBlock[1])
    grid[2] = trace.block
    grid[3] = trace.blockY
    frontLanes[1] = trace.frontBlock[0]
    frontLanes[2] = trace.frontBlock[1]
    scene[0] = trace.screenSteps
    scene[1] = trace.distantSteps
    scene[2] = flagsOf(
      trace,
      trace.temporal,
      trace.reconstruction,
      trace.bilateral,
      trace.sceneTraces,
      trace.distantTraces,
    )
    scene[3] = flagsOf(
      trace,
      trace.frontTemporal,
      trace.frontReconstruction,
      trace.frontBilateral,
      trace.frontSceneTraces,
      trace.frontDistantTraces,
    )
    taps[0] = trace.reconstructionSamples
    taps[1] = trace.bilateralSamples
    taps[2] = trace.screenMinimumOccupancy
    translucent[0] = trace.translucencyScreenQuality
    translucent[1] = trace.translucencyCache ? 1 : 0
    translucent[2] = hitUnlit ? 0 : hitLightFlags(trace.hit)
    translucent[3] = hitLightWord(trace.hit)
    putTraceLanes(staged, trace, imprintDepthBias, preExposure)
  }
}

/** The velocity stage's words of the image, a bit each (`ReflectionView.temporal.w`): it is still (1);
 *  nothing in it moves by itself (2, a still image's too); no see-through surface does (4); the layers'
 *  motion the last image drew is their own at this image's pixels (8); the movers' list holds this image's movers (16); and something moved that it does not hold (32). A word
 *  unsaid sets none. */
const stillnessOf = ({
  still,
  movers,
  layerMovers,
  layersOwn,
  moversListed,
  moversUnlisted,
}: ReflectionFrame) =>
  (still ? 1 : 0) |
  (still || movers === false ? 2 : 0) |
  (layerMovers === false ? 4 : 0) |
  (layersOwn ? 8 : 0) |
  (moversListed ? 16 : 0) |
  (moversUnlisted ? 32 : 0)

/**
 * The writer of a view uniform `buffer`: it stages this image's view — the view-projection, the
 * lit image's view-projection, its inverse and its drawn size, the geometry of a
 * surface's thickness (`screenSlabInto`) with the world size of a
 * pixel at a unit clip `w` — 2 /
 * (height · |row y of the view-projection|), the projection's vertical scale —, whether the screen
 * is traced, whether the trace answers the transparents' front
 * surface, the reflections' turn, the grid's extent and what a ray may spend and do
 * (`createTraceWriter`). The words
 * that differ from those it sent go up (`writeChanged`). Nothing is allocated by a call.
 */
export function createReflectionViewWriter(device: GPUDevice, buffer: GPUBuffer) {
  const staged = new Float32Array(REFLECTION_VIEW_WORDS)
  const words = new Uint32Array(staged.buffer)
  const traced = lanesOf(staged, 'traced')
  const front = lanesOf(staged, 'front')
  const temporal = lanesOf(staged, 'temporal')
  const scene = lanesOf(staged, 'scene')
  const writeTrace = createTraceWriter(staged)
  /** The inverse of the lit image's view-projection, made again at each call into the same doubles. */
  const inverse = new Float64Array(16)
  return (frame: ReflectionFrame, held: HeldImage) => {
    const m = frame.viewProjection
    copyMatrix4(staged, m, REFLECTION_VIEW_AT.viewProj)
    stageHeldImage(staged, frame, held, inverse)
    const [, height] = frame.size
    screenSlabInto(staged, REFLECTION_VIEW_AT.slab, m, height, frame.eye)
    staged[REFLECTION_VIEW_AT.eyeSpread] = eyeToPixelSpread(m, height)
    traced[0] = screenTraceable(frame, held) ? 1 : 0
    traced[1] = frame.depthKept ? 1 : 0
    front[0] = frame.front ? 1 : 0
    temporal[0] = frame.turn ?? 0
    temporal[2] = frame.frameIndex ?? 0
    temporal[3] = stillnessOf(frame)
    stageJitters(staged, frame, held)
    staged[REFLECTION_VIEW_AT.taps + 3] = frame.maxRay ?? 0
    // None staged yet: 0.
    words[REFLECTION_VIEW_AT.image] = Number(frame.image)
    staged[REFLECTION_VIEW_AT.imprintLeast] = frame.imprintLeast?.perDistance ?? 0
    staged[REFLECTION_VIEW_AT.imprintLeastSide] =
      (frame.imprintLeast?.side ?? 0) / CENTIMETRES_PER_METRE
    const trace = frame.settings ?? defaultReflections()
    const averaged = frame.imageAveraged !== false || trace.temporal || trace.frontTemporal
    temporal[1] = averaged ? (frame.frameIndex ?? 0) % NOISE_FRAMES : 0
    writeTrace(
      trace,
      frame.size,
      frame.imprintDepthBias ?? 0,
      frame.preExposure ?? 1,
      frame.hitUnlit ?? false,
    )
    if (frame.stageView) {
      scene[2] = scene[2]! | REFLECTION_COUNTS.REFLECTION_STAGE_VIEW
      scene[3] = scene[3]! | REFLECTION_COUNTS.REFLECTION_STAGE_VIEW
    }
    // The opaque layer's alone: it is the one whose rays the ray generation sends whole to the triangles (`reflectionTrianglesWhole`).
    if (frame.sceneTriangles) scene[2] = scene[2]! | REFLECTION_COUNTS.REFLECTION_SCENE_TRIANGLES
    if (frame.ownRays) scene[2] = scene[2]! | REFLECTION_COUNTS.REFLECTION_OWN_RAYS
    stageTraceDepths(staged, m, trace, frame)
    writeChanged(device, buffer, words, 0, REFLECTION_VIEW_WORDS)
  }
}

/** The lit image `held` staged beside `frame`'s view: its view-projection and that one's inverse
 *  (made into `inverse`), its drawn size, the image's exposure and the lit image's pre-exposure
 *  undone. */
function stageHeldImage(
  staged: Float32Array,
  frame: ReflectionFrame,
  held: HeldImage,
  inverse: Float64Array,
) {
  copyMatrix4(staged, held.viewProjection, REFLECTION_VIEW_AT.radianceViewProj)
  copyMatrix4(
    staged,
    invertMatrix4(inverse, held.viewProjection),
    REFLECTION_VIEW_AT.radianceInverse,
  )
  staged[REFLECTION_VIEW_AT.radiance] = held.size[0]
  staged[REFLECTION_VIEW_AT.radiance + 1] = held.size[1]
  staged[REFLECTION_VIEW_AT.radiance + 2] = frame.exposure ?? 1
  staged[REFLECTION_VIEW_AT.radiance + 3] = 1 / held.preExposure
}

/** The jitters of `frame`'s image and of the lit image `held`, then the first-person view's lanes
 *  (none said, 0) and the world's background (none said, black). */
function stageJitters(staged: Float32Array, frame: ReflectionFrame, held: HeldImage) {
  staged[REFLECTION_VIEW_AT.jitter] = frame.jitter?.[0] ?? 0
  staged[REFLECTION_VIEW_AT.jitter + 1] = frame.jitter?.[1] ?? 0
  staged[REFLECTION_VIEW_AT.jitter + 2] = held.jitter[0]
  staged[REFLECTION_VIEW_AT.jitter + 3] = held.jitter[1]
  for (let k = 0; k < 4; k++)
    staged[REFLECTION_VIEW_AT.firstPerson + k] = frame.firstPerson?.[k] ?? 0
  for (let k = 0; k < 3; k++) staged[REFLECTION_VIEW_AT.background + k] = frame.background?.[k] ?? 0
}

/** The depths the rays of `trace` test against, at the view-projection `m`'s scale, the scale of
 *  their reconstruction, the nearest hit of a first-person view, and the distance fields' reach and
 *  band `frame` hands the screen's hits over by. */
function stageTraceDepths(
  staged: Float32Array,
  m: ReflectionFrame['viewProjection'],
  trace: ReflectionSettings,
  frame: ReflectionFrame,
) {
  // The lit image is tested against the depth with the same per-projection scale as the march (orthographic views only), each
  // thickness scaled where it is stored (`screenRelativeThickness`): the depth scale's digits are a whole number.
  const digits = screenDepthDigits(m)
  staged[REFLECTION_VIEW_AT.light + 1] = trace.sampleDepthThickness * 10 ** -digits
  staged[REFLECTION_VIEW_AT.thickness] = trace.relativeThickness * 10 ** -digits
  staged[REFLECTION_VIEW_AT.historyThickness] = trace.historyDepthThickness * 10 ** -digits
  staged[REFLECTION_VIEW_AT.reconstructionScale] = trace.reconstructionRoughnessScale
  staged[REFLECTION_VIEW_AT.firstPersonMinimum] = trace.firstPersonMinimumHitDistance
  staged[REFLECTION_VIEW_AT.fieldReach] = trace.screenFieldlessOnly ? (frame.fieldReach ?? 0) : 0
  staged[REFLECTION_VIEW_AT.fieldVoxel] = frame.fieldBand?.[0] ?? 0
  staged[REFLECTION_VIEW_AT.fieldSlope] = frame.fieldBand?.[1] ?? 0
}
