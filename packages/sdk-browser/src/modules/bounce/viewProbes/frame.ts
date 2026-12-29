import {
  meshStageOf,
  meshTraceSettingsOf,
  wantsMeshStage,
} from '../../../lighting/bounce/screen/meshStage.ts'
import { isPending, isStarted } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { imagesSinceChange } from '../../../frame/render/noiseFrame.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { ReflectionSettings } from '../../../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { ViewProbeFrameMetrics } from '../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { readHizSetting } from '../../../../../sdk-core/src/contracts/hizOptions.ts'
import { screenDepthDigits } from '../../../visibility/hiz/gpu/screenSlab.ts'
import { blueNoiseNow, blueNoiseRefused } from '../../../gpu/noise/blueNoiseTextures.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { lightAtlasFormat, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { FLAGS_VIEW, viewOf } from '../../../materials/surface/surfaceOutputs.ts'
import { waterFrontOf } from '../../water/engine.ts'
import {
  reflectionSceneGroup,
  reflectionGroup,
  reflectionLightView,
} from '../../../lighting/rays/view/group.ts'
import { rayFogReadOf } from '../../../lighting/rays/view/rayFog.ts'
import { screenTraceable } from '../../../lighting/reflections/litImage.ts'
import { demandSurfaceAtlas, surfaceHitReads } from '../../../lighting/surfaceAtlas/frame.ts'
import {
  sceneRaysOf,
  type SceneRays,
} from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import type { ViewProbeImage } from './modeFlags.ts'
import type { ViewProbeStage } from './stage.ts'
import type { MarkProbes } from '../../../lighting/bounce/pool/marks.ts'
import { lightingPhase } from '../../../lighting/surfaceAtlas/lighting/phase.ts'
import { bounceHitShadingOf } from '../../../frame/render/bounceHitShading.ts'
import { exposureChange, preExposureOf } from '../../../post/exposure/pre.ts'
import { mostClosures } from '../../../frame/prepare/closures.ts'
import { singleBounceLightWord } from '../../../lighting/rays/hit/listPasses.ts'
import { probeHitShadedOf, releaseProbeHitShaded } from './hitShadedStage.ts'
import {
  bounceLitAhead,
  castsThroughTriangles,
  indirectSourceOf,
  viewProbesCast,
} from '../../../lighting/bounce/screen/cast.ts'
import {
  castNoProbes,
  leaveToSkyLight,
  tellLighting,
} from '../../../lighting/bounce/screen/indirectWords.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { encodeOcclusionOnly } from './encodePixels.ts'
import { OCCLUSION_BINDINGS } from './occlusionWgsl.ts'
import { occlusionTrianglesStageOf } from './occlusionTriangles.ts'
import {
  ensureFieldOcclusion,
  type FieldOcclusion,
  fieldOcclusionGeometry,
  fieldOcclusionSettings,
  fieldSearchesOcclusion,
  reservoirOcclusionSettings,
  reservoirSearchesOcclusion,
} from './occlusionOnly.ts'
import {
  followHistory,
  imagesToForget,
  probeInputsReady,
} from '../../../lighting/bounce/screen/historyReady.ts'
import { encodeProbePlacement, encodeProbeTrace } from './encode.ts'
import type { CastRun, ViewProbeRun } from './encodeRun.ts'
import { createViewProbeGroups, type ViewProbeGroups } from './groups.ts'
import { moverListBuffer, moverListRun } from '../../../lighting/movers/moverList.ts'
import { passRanks, type ViewProbeInputs } from './groupParts.ts'
import type { ViewProbeStore } from '../../../lighting/bounce/screen/store.ts'
import { viewProbeKernelsOf, type ViewProbeKernelStore } from './kernelStore.ts'
import { viewProbeStoreOf } from '../../../lighting/bounce/screen/storeOf.ts'
import {
  SCREEN_CLOSURES_GATHERED,
  type ViewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { temporalActive } from '../../../post/taa/frameState.ts'
import { admitYoungWords, ensureViewProbeView, imageGeometry, type ViewProbeView } from './view.ts'
import { viewProbeVectors } from '../../../lighting/bounce/screen/vectorSource.ts'
import { closureTilesOf } from '../../../visibility/closureTiles/closureTiles.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The metrics of an image of `settings`: what it cast — `geometry`, with what it read — or, with none, why it cast none. */
function metricsOf(
  settings: ViewProbeSettings,
  geometry: ViewProbeGeometry | undefined,
  read: {
    history?: boolean
    screen?: boolean
    velocity?: boolean
    traced?: boolean
    bytes?: number
    cacheBytes?: number
  },
  unavailable: string | null,
): ViewProbeFrameMetrics {
  const g = geometry
  return {
    level: settings.level,
    tile: g?.tile ?? settings.downsampleFactor,
    uniformProbes: g?.uniform ?? 0,
    adaptiveCapacity: g?.maxAdaptive ?? 0,
    tracingResolution: settings.tracingResolution,
    raysPerImage: g && settings.enabled ? (g.uniform + g.maxAdaptive) * g.tracing * g.tracing : 0,
    atlas: g && settings.enabled ? [g.tilesX, g.rows] : [0, 0],
    history: !!read.history,
    screenTraces: settings.enabled && !!read.screen && settings.values.viewProbeScreenTraces,
    sceneTraces: !!g && settings.enabled && settings.values.viewProbeSceneTraces,
    meshTraces: !!read.traced,
    velocity: !!read.velocity,
    bytes: read.bytes ?? 0,
    probeCache: !!read.cacheBytes && settings.probeCache,
    probeCacheResolution: read.cacheBytes ? settings.cache.resolution : 0,
    probeCacheBytes: read.cacheBytes ?? 0,
    unavailable,
  }
}

/** The frame's resources the probes read, handed to `placeProbes`. */
interface Needed {
  device: GPUDevice
  reflection: NonNullable<WebgpuPagesRuntime['gpu']['reflection']>
  surfaces: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>
  deferred: NonNullable<WebgpuPagesRuntime['gpu']['deferred']>
  depth: NonNullable<ReturnType<NonNullable<WebgpuPagesRuntime['vis']['gpuHiz']>['depth']>>
  lightView: GPUBuffer
  lights: GPUBuffer
  noise: NonNullable<ReturnType<typeof blueNoiseNow>>
}

/** What each view needs of its frame (`neededOf`), by the view's key: written over at each image, nothing made. */
const neededByView = new WeakMap<object, Needed>()

/** What an image needs of the frame to cast probes, or nothing while the frame lacks any of it: the device, the
 *  reflection (its depth pyramid, its last lit image, its view), the G-buffer, the lights, the lighting and the blue noise,
 *  in the view's record (`neededByView`). */
function neededOf(rt: WebgpuPagesRuntime): Needed | undefined {
  const { gpu, vis, lights, run } = rt
  const { device, reflection, surfaces, deferred } = gpu
  const depth = vis.gpuHiz?.depth(),
    lightView = reflectionLightView(rt)
  if (
    !device ||
    !reflection ||
    !surfaces ||
    !deferred ||
    !depth ||
    !lightView ||
    !lights.buffer ||
    !run.depthDrawn
  )
    return undefined
  const noise = blueNoiseNow(device)
  if (!noise) return undefined
  const key = viewKey(gpu)
  let needed = neededByView.get(key)
  if (!needed) neededByView.set(key, (needed = {} as Needed))
  needed.device = device
  needed.reflection = reflection
  needed.surfaces = surfaces
  needed.deferred = deferred
  needed.depth = depth
  needed.lightView = lightView
  needed.lights = lights.buffer
  needed.noise = noise
  return needed
}

/** Why the blue noise is not there to read, or nothing where it is: its texture is made at the
 *  first ask, holding a stand-in until its file lands, and is missing only where it was refused.
 *  Asks nothing. */
const noiseWhy = (device: GPUDevice | undefined) =>
  device && blueNoiseRefused(device) && !blueNoiseNow(device)
    ? 'the blue noise was refused'
    : undefined

const BASE_VIEW = viewOf('baseMetal')
const NORMALS_VIEW = viewOf('normalRough')
const EMISSIVE_AO_VIEW = viewOf('emissiveAo')

/** What the groups name of the frame, filled in `store.inputs` (made on the first image, then written over, nothing allocated): its normals, flags and lobes, its base colours and metalness and its emission and occlusion, the lights, the cascades (or the lighting's stand-ins), the world field the rays are marched through and the surface atlas their hits read, the vectors of the image (or the stand-in of
 *  none) and the blue noise (made: the image asked for it before it cast). */
function inputsOf(
  rt: WebgpuPagesRuntime,
  { device, surfaces, deferred, lights, noise }: Needed,
  store: ViewProbeStore,
  vectors: GPUTextureView | undefined,
  light: LightAtlasFormat,
): ViewProbeInputs {
  const frames = surfaces.views(),
    probes = rt.bounce.probes
  const cache = probes?.cache.views ?? store.noCache(device, light)
  // The groups tell a change by each resource they name (`createViewProbeGroups`), not by the object that holds them.
  const inputs = (store.inputs ??= {} as ViewProbeInputs)
  inputs.normals = frames[NORMALS_VIEW]
  inputs.flags = frames[FLAGS_VIEW]
  inputs.closureNormals = surfaces.closureNormals
  inputs.closureTiles = closureTilesOf(rt)
  inputs.base = frames[BASE_VIEW]
  inputs.emissiveAo = frames[EMISSIVE_AO_VIEW]
  inputs.lobes = surfaces.lobesView
  inputs.lights = lights
  inputs.fog = rayFogReadOf(rt.gpu, deferred.placeholders)
  inputs.bounceGrid = probes?.uniform ?? deferred.placeholders.bounceGrid
  inputs.probes = probes?.table ?? deferred.placeholders.probes
  surfaceHitReads(rt, device, inputs, light)
  inputs.vectors = vectors ?? store.noVectors(device)
  inputs.blue = noise.view
  inputs.cacheFinal = cache.final
  inputs.cacheRaw = cache.raw
  inputs.cacheSky = cache.sky
  inputs.cachePdf = cache.pdf
  const selection = rt.run.gpuSelection
  inputs.worlds = selection?.worlds ?? store.noPoses(device)
  inputs.previous = selection?.previous ?? store.noPoses(device)
  inputs.movers = moverListBuffer(rt, device)
  return inputs
}

/** The groups of the view for the kernels and the filter's passes asked: made again where either changed (each pass has a group of its own),
 *  the history dropped where the texture the next image reads is no longer the one the last wrote: the passes' parity (the rays read the
 *  gathered texture the last passes wrote), or, where probes reuse the last image's light, from no pass to some and back (`gatheredFirst`: the composite
 *  writes another texture). The passes' uniforms are made again only where their count changed. */
function groupsOf(
  view: ViewProbeView,
  device: GPUDevice,
  kernels: NonNullable<ViewProbeView['kernels']>,
  settings: ViewProbeSettings,
) {
  const passes = settings.spatialFilterPasses
  let ranks = view.ranks
  if (!ranks || view.passes !== passes) {
    const { passes: last } = view
    if (
      last !== undefined &&
      ((last & 1) !== (passes & 1) || (view.resources.unfiltered && !last !== !passes))
    )
      view.history = false
    view.passes = passes
    // The passes' uniforms of the groups it replaces may still be named by this image's commands: they go with the frame's retire list.
    if (ranks) retire(device, ranks)
    ranks = view.ranks = passRanks(device, passes)
    view.groups = undefined
  }
  if (view.kernels !== kernels || !view.groups) {
    view.kernels = kernels
    view.groups = createViewProbeGroups(device, kernels, view.resources, ranks.buffers)
  }
  return view.groups
}

/** The result handed to the lighting, and the view moved on to its next image. */
function handOver(
  needed: Needed,
  state: ViewProbeView,
  settings: ViewProbeSettings,
  ready: boolean,
) {
  tellLighting(
    needed.deferred,
    settings,
    (settings.backfaceDiffuse ? 0 : 2) +
      (settings.occlusion && settings.values.viewProbeNearOcclusionApplyDuringIntegration ? 4 : 0) +
      (state.closures > 1 ? SCREEN_CLOSURES_GATHERED : 0),
  )
  const { closures } = state.resources
  state.indirect = state.resources.history[state.turn]
  state.indirectClosures = closures?.history[state.turn]
  state.nearBounce = settings.nearBounce ? state.resources.nearBounceHistory[state.turn] : undefined
  state.nearBounceClosures = settings.nearBounce ? closures?.nearBounce[state.turn] : undefined
  state.viewProjection.set(needed.reflection.frame.viewProjection)
  state.turn = (1 - state.turn) as 0 | 1
  followHistory(state, ready)
}

/** An image of probes placed and not yet traced: what its trace and its hand-over to the lighting read. */
interface PlacedProbes {
  /** The probes just placed, which the pool's pass marks the cells they stand in from. */
  marks: MarkProbes
  store: ViewProbeStore
  needed: Needed
  state: ViewProbeView
  settings: ViewProbeSettings
  run: ViewProbeRun
  /** The run of the probes placed (`encodeProbePlacement`). */
  cast: CastRun
  geometry: ViewProbeGeometry
  /** What the image read of the last one, whether its rays went through the scene's triangles and whether the movers' list was listed this
   *  image (`moverListRun`), for its metrics. */
  read: {
    history: boolean
    screen: boolean
    velocity: boolean
    traced: boolean
    movers: boolean
  }
}

/** Writes the parameters of an image: the stochastic phase, what the image reads of the last one (`read`),
 *  the probe cache where it is on, and the thickness and depth settings. */
function writeImageParameters(
  rt: WebgpuPagesRuntime,
  state: Pick<ViewProbeView, 'write' | 'previousInverse'> &
    Partial<Pick<ViewProbeView, 'young' | 'frame'>>,
  geometry: ViewProbeGeometry,
  settings: ViewProbeSettings,
  reflection: Needed['reflection'],
  { history, screen, velocity, movers }: PlacedProbes['read'],
  lobes: ReflectionSettings,
  traced: ReturnType<typeof tracedSceneOf>,
) {
  const { held } = reflection.lit
  const cacheViews = rt.bounce.probes?.cache.views
  const phase = lightingPhase(rt)
  const { viewProjection } = reflection.frame
  invertMatrix4(state.previousInverse, held.viewProjection)
  const image = IMAGE
  image.frame = phase
  image.cast = state.frame ?? 0
  image.sequence = rt.context.freezeTemporalSequences === true ? 0 : image.cast
  image.history = history
  image.screen = screen
  image.cache = !!cacheViews && settings.probeCache
  image.velocity = velocity
  image.previousInverse = state.previousInverse
  // The thicknesses scaled where they are stored (`screenRelativeThickness`): the depth scale's digits are a whole number.
  const digits = screenDepthDigits(viewProjection)
  image.relativeThickness = settings.values.viewProbeRelativeDepthThickness * 10 ** -digits
  image.depthThicknessScale = 10 ** -digits
  image.historyThickness = settings.values.viewProbeHistoryDepthTestThickness * 10 ** -digits
  image.fullResDepth = readHizSetting(rt, 'hizFullResDepth')
  image.skylightLeak = lobes.skylightLeakColor
  image.roughSpecularFoliage = lobes.maxRoughnessEvaluateFoliage
  image.posesMoving = !!rt.run.gpuSelection?.posesMoving
  image.movers = movers
  image.eye = rt.run.gate.cam.eye
  image.exactLight = settings.cache.light !== 'r11g11b10'
  image.rays = traced?.rays
  image.hitLight = traced?.hitShaded ? singleBounceLightWord(lobes.hit) : 0
  const pre = preExposureOf(rt)
  image.exposure = pre.exposure
  // The light the probes keep is pre-exposed: what the last image kept is brought to this one's pre-exposure.
  image.historyExposure = exposureChange(pre.now, pre.previous)
  image.historyView = rt.run.diagnostic === 'view-probe-history-frames'
  image.youngHistory = !!state.young
  // The jitter's first phase, the one two worlds that reached one still view meet alike (`spStayingPixel`); every image where none turns.
  const taa = rt.gpu.temporal?.frame
  image.canonicalJitter = !temporalActive(taa) || taa!.sample === 0
  state.write(geometry, settings, image)
}

/** What an image tells its kernels (`writeImageParameters`), written over at each image: the writer reads it at once; let go at
 *  a session's close. */
const IMAGE: ViewProbeImage = frameRecord({
  frame: 0,
  cast: 0,
  sequence: 0,
  history: false,
  screen: false,
  cache: false,
  velocity: false,
  previousInverse: undefined!,
  relativeThickness: 0,
  depthThicknessScale: 1,
  historyThickness: 0,
  fullResDepth: false,
  skylightLeak: undefined!,
  roughSpecularFoliage: 0,
  posesMoving: false,
  movers: false,
  eye: undefined!,
  exactLight: false,
  rays: undefined,
  hitLight: 0,
  exposure: 1,
  historyExposure: 1,
  historyView: false,
  youngHistory: false,
})

/**
 * The scene stage that casts the rays the screen left through the scene's triangles, or none where this image marches them through the
 * world field: the level casts probes with scene traces and `viewProbeHardwareRayTracing` on, the lighting made the scene
 * trace for this image (`sceneRaysOf`) and the stage's program is compiled (`ViewProbeKernelStore.tracedMakerFor`, not waited for). The scene trace it
 * answers with is the one the image's parameters are written for.
 */
function tracedSceneOf(
  rt: WebgpuPagesRuntime,
  store: ViewProbeStore,
  device: GPUDevice,
  settings: ViewProbeSettings,
  groups: ViewProbeGroups,
  light: LightAtlasFormat,
  state: ViewProbeView,
): TracedScene | undefined {
  const rays = castsThroughTriangles(settings.values)
    ? sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
    : undefined
  const previous = rt.run.gpuSelection?.previous
  // No hit shading this image where the rays are marched or the scene has no trace to cast through: the view's lists are given back.
  if (!rays || !previous) {
    releaseProbeHitShaded(state)
    return undefined
  }
  // The rays' hits lit where they stand (`hardwareTraceShadingMode: 'hitShading'`): the stage that marks them and the passes that light them, else the imprints' light.
  const lit = probeHitShadedOf(
    device,
    state,
    settings,
    bounceHitShadingOf(rt),
    rays,
    light,
    groups.cast.hitShaded,
  )
  const scene = imageOf(state).traced
  if (lit) {
    scene.rays = rays
    scene.hitShaded = lit
    scene.traced.pipeline = lit.kernels.traced.pipeline()
    scene.traced.groups = groups.cast.tracedScene(lit.kernels.traced.layouts, rays, previous)
    return scene
  }
  const kernels = viewProbeKernelsOf(store)
  const kernel = rays.sceneTrace.maskHold.use(
    'screen bounce',
    kernels.tracedKeyOf(settings, light),
    kernels.tracedMakerFor(device, settings, light),
    isStarted,
    isPending,
  )?.kernel
  if (!kernel?.ready) return undefined
  scene.rays = rays
  scene.hitShaded = undefined
  scene.traced.pipeline = kernel.pipeline()
  scene.traced.groups = groups.cast.tracedScene(kernel.layouts, rays, previous)
  return scene
}

/**
 * The meshes' fields stage of this image (`wantsMeshStage`, `meshStageOf`): the scene's meshes culled to the view's grid and the stage's pipeline and group, or none while the trace is off, the scene stage
 * casts through triangles, or any resource is not ready (`ViewProbeKernelStore.meshesFor`, not waited for).
 */
function meshesOf(
  rt: WebgpuPagesRuntime,
  store: ViewProbeStore,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  settings: ViewProbeSettings,
  kernels: NonNullable<ViewProbeView['kernels']>,
  traced: boolean,
  viewProjection: ArrayLike<number>,
  rays: GPUBuffer,
) {
  const trace = meshTraceSettingsOf(rt, device)
  if (!wantsMeshStage(trace, settings.values.viewProbeSceneTraces, traced)) return undefined
  const kernel = viewProbeKernelsOf(store).meshesFor(device, settings, kernels)
  return meshStageOf(rt, device, encoder, store.meshes, kernel, trace, viewProjection, rays)
}

/** Whether the history of the probes is read: the last image of the view left one, drawn with the view-projection the last lit image holds and at the same size. It is
 *  dropped: on a cut of the view (`historyCut`) and when asked to be cleared at every image. */
function historyKept(
  rt: WebgpuPagesRuntime,
  state: ViewProbeView,
  settings: ViewProbeSettings,
  geometry: ReturnType<typeof imageGeometry>,
  reflection: Needed['reflection'],
) {
  const { held } = reflection.lit
  return (
    !rt.bounce.historyLost &&
    !reflection.frame.historyCut &&
    !settings.values.viewProbeClearHistoryEveryFrame &&
    !!state.history &&
    held.valid &&
    held.size[0] === geometry.width &&
    held.size[1] === geometry.height &&
    sameValues(held.viewProjection, state.viewProjection)
  )
}

/** The run of an image of probes: what the encoders of its passes read. */
function runOf(
  rt: WebgpuPagesRuntime,
  store: ViewProbeStore,
  state: ViewProbeView,
  kernels: NonNullable<ViewProbeView['kernels']>,
  settings: ViewProbeSettings,
  needed: Needed,
  bound: ViewProbeRun['groups'],
  traced: ReturnType<typeof tracedSceneOf>,
  meshes: ViewProbeRun['meshes'],
): ViewProbeRun {
  const { device, reflection, depth, lightView } = needed
  const sky = skyLightReadOf(rt)
  const run = imageOf(state).run
  run.kernels = kernels
  run.resources = state.resources
  run.groups = bound
  run.reflection = reflectionGroup(reflection, depth, lightView, sky)
  run.sceneReflection = reflectionSceneGroup(reflection, lightView, sky)
  run.settings = settings
  run.closures = Math.min(state.resources.closures?.held ?? 1, mostClosures(rt))
  run.cache = rt.bounce.probes?.cache
  run.traced = traced?.traced
  run.hitShaded = traced?.hitShaded
  run.occlusionTriangles = occlusionTrianglesStageOf(
    rt,
    device,
    settings,
    bound.occlusionTriangles,
    bound.closureOcclusionTriangles,
  )
  run.meshes = meshes
  run.closureTiles = store.inputs?.closureTiles
  run.stage = stageOf(rt, store, device, settings, kernels, state)
  return run
}

/** What the image reads of the last: its geometry, its history where one is kept (`historyKept`),
 *  the screen where it is traced — the depth drawn and the lit image held of this view, no cut since (`screenTraceable`); under a
 *  view of one lighting term the held image is still lit as beauty lights it (`litFirst.ts`), so every view traces the screen —,
 *  and the surfaces' `vectors` where the history is read. */
function imageReads(
  rt: WebgpuPagesRuntime,
  state: ViewProbeView,
  settings: ViewProbeSettings,
  { reflection }: Needed,
  vectors: ReturnType<typeof viewProbeVectors>,
  read: PlacedProbes['read'],
) {
  const { held } = reflection.lit
  const geometry = imageGeometry(state, rt.gpu.targetSize, settings)
  read.history = historyKept(rt, state, settings, geometry, reflection)
  read.screen = screenTraceable(reflection.frame, held)
  read.velocity = read.history && !!vectors
  return geometry
}

/**
 * The first half of an image of probes, over the frame's resources: the inputs the groups name, the history read only where the
 * last image of the view left one drawn with the view-projection the last lit image holds, at the same size,
 * the surfaces' vectors of this image read with it, the parameters written and the probes placed; the rest of the image is
 * `traceViewProbes`.
 */
function placeProbes(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  needed: Needed,
  store: ViewProbeStore,
  state: ViewProbeView,
  kernels: NonNullable<ViewProbeView['kernels']>,
  settings: ViewProbeSettings,
) {
  const { device, reflection } = needed
  const placed = imageOf(state).placed
  const { read } = placed
  // The rays marched through the field read the surface atlas at their hits: it is made for the images to come.
  if (settings.values.viewProbeSceneTraces) demandSurfaceAtlas(rt)
  const vectors = viewProbeVectors(rt)
  // The young history's words, admitted on their own: refused, the probes are drawn without its filter.
  admitYoungWords(state, device, rt.diag)
  const groups = groupsOf(state, device, kernels, settings)
  const geometry = imageReads(rt, state, settings, needed, vectors, read)
  const bound = groups(state.turn, inputsOf(rt, needed, store, vectors, kernels.features.light))
  const lobes = reflection.settings(rt.context, waterFrontOf(rt))
  const traced = tracedSceneOf(rt, store, device, settings, bound, kernels.features.light, state)
  const meshes = meshesOf(
    rt,
    store,
    device,
    encoder,
    settings,
    kernels,
    !!traced,
    reflection.frame.viewProjection,
    state.resources.meshRays,
  )
  // The movers' list of the image (`moverList.ts`, every reader's), where the rays are cast through the triangles: their reach past the cache
  // is traced through its clusters (`spMoversReach`). The march reads none: its hits are told moving by their placement's pose.
  const movers = traced ? moverListRun(rt, device) : undefined
  read.traced = !!traced
  read.movers = !!movers
  writeImageParameters(rt, state, geometry, settings, reflection, read, lobes, traced)
  const run = runOf(rt, store, state, kernels, settings, needed, bound, traced, meshes)
  run.movers = movers
  // The turn the records are marked from is this image's: the hand-over, after the trace, moves it on.
  placed.cast = encodeProbePlacement(encoder, run)
  placed.marks = probesOf(state, geometry, state.turn)
  placed.store = store
  placed.needed = needed
  placed.state = state
  placed.settings = settings
  placed.run = run
  placed.geometry = geometry
  return placed
}

/** The scene stage an image casts its rays through (`tracedSceneOf`), written over at each image. */
interface TracedScene {
  rays: SceneRays
  hitShaded: ViewProbeRun['hitShaded']
  readonly traced: { pipeline: GPUComputePipeline; groups: readonly [GPUBindGroup, GPUBindGroup] }
}

/** The stage a pass of the frame adds (`stageOf`): its pipeline and the stage, which its encode is handed to; made once. */
interface AddedStage {
  pipeline: GPUComputePipeline
  added: ViewProbeStage | undefined
  readonly encode: (pass: GPUComputePassEncoder) => void
}

/** What an image of a view's probes answers, kept by the view and written over at each image: its scene stage, its added stage, its run
 *  and what its placement hands its trace. */
interface ViewImage {
  readonly traced: TracedScene
  readonly stage: AddedStage
  readonly run: ViewProbeRun
  readonly placed: PlacedProbes
}
const images = new WeakMap<ViewProbeView, ViewImage>()

/** The records of `view`'s images, made at its first. */
function imageOf(view: ViewProbeView) {
  let image = images.get(view)
  if (!image) {
    const stage: AddedStage = {
      pipeline: undefined!,
      added: undefined,
      encode: (pass) => stage.added!.encode(pass),
    }
    images.set(
      view,
      (image = {
        traced: {
          rays: undefined!,
          hitShaded: undefined,
          traced: { pipeline: undefined!, groups: undefined! },
        },
        stage,
        run: {} as ViewProbeRun,
        placed: {
          read: { history: false, screen: false, velocity: false, traced: false },
        } as PlacedProbes,
      }),
    )
  }
  return image
}

/** The bind group of the field's occlusion pass, made again where what it names moved. */
function fieldOcclusionGroup(
  device: GPUDevice,
  run: FieldOcclusion,
  kernel: NonNullable<ReturnType<ViewProbeKernelStore['occlusionFor']>>,
  surfaces: Needed['surfaces'],
  noise: Needed['noise'],
) {
  const frames = surfaces.views()
  const normals = frames[NORMALS_VIEW]
  const flags = frames[FLAGS_VIEW]
  const { next } = run.identity
  next[0] = normals
  next[1] = flags
  next[2] = noise.view
  next[3] = kernel.layout
  if (!run.group || run.identity.moved())
    run.group = device.createBindGroup({
      layout: kernel.layout,
      entries: namedEntries(OCCLUSION_BINDINGS.at, {
        params: { buffer: run.params },
        normals,
        flags,
        occlusion: run.view,
        blue: noise.view,
      }),
    })
}

/** What the occlusion alone reads of the last image (`writeImageParameters`): no history, no vectors, no traced rays; the screen
 *  where it is traced, written at each image. */
const TILE_READ: PlacedProbes['read'] = {
  history: false,
  screen: false,
  velocity: false,
  traced: false,
  movers: false,
}

/**
 * THE NEAR OCCLUSION of this image for a gather that casts no probes, over the settings `settingsOf` makes of the probes' (none where the gather searches none): the view probes' occlusion pass alone, no probe cast and no temporal blend.
 * Answers the amount it wrote and the pixels a texel stands for (`FieldOcclusion.answer`, kept), none while the pass compiles or the frame lacks the surfaces.
 */
function encodeTileOcclusion(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  settingsOf: (base: ViewProbeSettings, width: number) => ViewProbeSettings | undefined,
) {
  const store = viewProbeStoreOf(rt)
  const settings = settingsOf(store.read(rt.context), rt.gpu.targetSize[0])
  if (!settings) {
    store.fieldOcclusion?.dispose()
    store.fieldOcclusion = undefined
    return undefined
  }
  const needed = neededOf(rt)
  if (!needed) return undefined
  const { device, reflection, depth, lightView, surfaces, noise } = needed
  const kernel = viewProbeKernelsOf(store).occlusionFor(device, settings)
  if (!kernel) return undefined
  const size = rt.gpu.targetSize
  const run = (store.fieldOcclusion = ensureFieldOcclusion(
    store.fieldOcclusion,
    device,
    size,
    settings,
  ))
  const geometry = fieldOcclusionGeometry(run, size, settings)
  TILE_READ.screen = screenTraceable(reflection.frame, reflection.lit.held)
  writeImageParameters(
    rt,
    run,
    geometry,
    settings,
    reflection,
    TILE_READ,
    reflection.settings(rt.context, waterFrontOf(rt)),
    undefined,
  )
  fieldOcclusionGroup(device, run, kernel, surfaces, noise)
  encodeOcclusionOnly(
    encoder,
    reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt)),
    kernel.pipelines.occlusion,
    run.group!,
    geometry,
    settings.occlusionDownsample,
  )
  return run.answer
}

/** The settings of the field's near occlusion pass over the probes' `base`, none where the field searches none. */
const fieldOcclusionOf = (base: ViewProbeSettings) =>
  fieldSearchesOcclusion(base) ? fieldOcclusionSettings(base) : undefined

/** The settings of the resampled gather's near occlusion pass over the probes' `base` for a view `width` pixels wide, none where it searches none. */
const reservoirOcclusionOf = (base: ViewProbeSettings, width: number) =>
  reservoirSearchesOcclusion(base, width) ? reservoirOcclusionSettings(base, width) : undefined

/** THE FIELD'S NEAR OCCLUSION (`diffuseGridNearOcclusionRadius`, run for the field with a reach of twice the radius in pixels), over the tile the radius names. */
export const encodeFieldOcclusion = (rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) =>
  encodeTileOcclusion(rt, encoder, fieldOcclusionOf)

/** THE RESAMPLED GATHER'S NEAR OCCLUSION (`resampledGatherNearOcclusion`, the same pass with a reach of `resampledGatherNearOcclusionMaxScreenTraceFraction` of the view's width). */
export const encodeReservoirOcclusion = (rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) =>
  encodeTileOcclusion(rt, encoder, reservoirOcclusionOf)

/** The stage a pass of the frame added (`rt.bounce.stage`) with its kernel, where it is compiled and the probe cache is there to read. */
function stageOf(
  rt: WebgpuPagesRuntime,
  store: ViewProbeStore,
  device: GPUDevice,
  settings: ViewProbeSettings,
  kernels: NonNullable<ViewProbeView['kernels']>,
  view: ViewProbeView,
) {
  const added = rt.bounce.stage
  if (!added || !rt.bounce.probes?.cache) return undefined
  const started = viewProbeKernelsOf(store).stageFor(device, settings, kernels, added)
  if (!started.started(rt.run.gate)) return undefined
  const { stage } = imageOf(view)
  stage.pipeline = started.pipeline()
  stage.added = added
  return stage
}

/** The view's probes given back, and the lighting left none to read. */
function release(rt: WebgpuPagesRuntime) {
  rt.gpu.viewProbes?.dispose()
  rt.gpu.viewProbes = undefined
}

/**
 * THE VIEW PROBES OF THE IMAGE, in two halves (`placeViewProbes`, `traceViewProbes`) with the probe pool's pass between them,
 * after the depth pyramid and the reflections — which made the view's uniform and hold the last lit image — and before the lighting,
 * which reads what they leave (`ViewProbeView.indirect`, named by `directLightResources`). An image that cannot cast them — no lit
 * surface, kernels still compiling, a device that refused them, a budget with no room — leaves the lighting none: its pixels then
 * take the sky light's irradiance, as they did before the view probes. A level `'off'`, or no bounce, gives the view's probes back
 * altogether. The placement is encoded here, and answers the image placed — none where the image cast none —, which the trace takes.
 */
export function placeViewProbes(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
): PlacedProbes | undefined {
  const { gpu } = rt
  const store = viewProbeStoreOf(rt)
  const settings = store.read(rt.context)
  if (!viewProbesCast(rt)) {
    release(rt)
    castNoProbes(rt)
    return
  }
  const needed = neededOf(rt)
  if (!needed)
    return skip(rt, store, settings, noiseWhy(gpu.device) ?? 'no lit image to cast the probes on')
  const kernels = viewProbeKernelsOf(store).kernelsFor(
    needed.device,
    settings,
    cacheLightOf(rt, needed.device, settings),
    needed.surfaces.closures > 1,
  )
  // Drawn without the probes while their kernels compile: their landing draws a view at rest again (`drawnWithout`).
  store.drawnWithout ||= !kernels
  if (!kernels) return skip(rt, store, settings, store.reason ?? 'the view probes are compiling')
  const view = ensureViewProbeView(
    gpu.viewProbes,
    needed.device,
    gpu.allocatedSize,
    settings,
    needed.surfaces.closures,
  )
  if (typeof view === 'string') {
    gpu.viewProbes = undefined
    return skip(rt, store, settings, view)
  }
  gpu.viewProbes = view
  return placeProbes(rt, encoder, needed, store, view, kernels, settings)
}

/** An image that casts no probes, `why`: the lighting left the sky light's irradiance, the view's last results let go, and the metrics
 *  saying why. */
function skip(
  rt: WebgpuPagesRuntime,
  store: ViewProbeStore,
  settings: ViewProbeSettings,
  why: string,
) {
  const { gpu } = rt
  leaveToSkyLight(rt, settings)
  if (gpu.viewProbes) {
    gpu.viewProbes.indirect = undefined
    gpu.viewProbes.indirectClosures = undefined
    gpu.viewProbes.nearBounce = undefined
    gpu.viewProbes.nearBounceClosures = undefined
    gpu.viewProbes.history = false
  }
  store.metrics = metricsOf(
    settings,
    undefined,
    { bytes: gpu.viewProbes?.bytes, cacheBytes: rt.bounce.probes?.cache.bytes },
    why,
  )
  return undefined
}

/** The second half of the view probes of the image, once the pool's pass has marked the cells the placed probes stand in: the rays
 *  chosen and traced, the filter, the pixels shaded, the result handed to the lighting and the metrics of what the image cast.
 *  Nothing where the image could not cast (`placeViewProbes` answered none). */
export function traceViewProbes(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  placed: PlacedProbes | undefined,
) {
  if (!placed) return
  const { store, needed, state, settings, run, cast, geometry, read } = placed
  encodeProbeTrace(encoder, run, cast)
  handOver(needed, state, settings, probeInputsReady(rt))
  store.metrics = metricsOf(
    settings,
    geometry,
    { ...read, bytes: state.bytes, cacheBytes: rt.bounce.probes?.cache.bytes },
    null,
  )
}

/** The probes of the view's turn `turn`, for the pool to mark the cells they stand in from (`../pool/pool.ts`): their records, the
 *  count of the adaptive ones placed and the shape of the atlas they lie in, written over in the view's record of the turn
 *  (`ViewProbeView.marks`). */
function probesOf(view: ViewProbeView, geometry: ViewProbeGeometry, turn: 0 | 1): MarkProbes {
  const marks = view.marks[turn]
  marks.uniform = geometry.uniform
  marks.maxAdaptive = geometry.maxAdaptive
  marks.tilesX = geometry.tilesX
  marks.rows = geometry.rows
  return marks
}

/** The probes the view's last image cast, the records of the turn it took, the one this image's cast then takes in its turn; none
 *  where the last image cast none. */
export function lastCastProbes(view: ViewProbeView | undefined): MarkProbes | undefined {
  const geometry = view?.image
  if (!view?.history || !geometry) return undefined
  return probesOf(view, geometry, (1 - view.turn) as 0 | 1)
}

/** The format the probe cache's final maps are read in this image: that of the maps held, else the one the settings ask of the device. */
const cacheLightOf = (rt: WebgpuPagesRuntime, device: GPUDevice, settings: ViewProbeSettings) =>
  rt.bounce.probes?.cache.views?.light ?? lightAtlasFormat(settings.cache.light, device.features)

/** Asks the view probes' kernels of the device at a frame's entry, off the frame, once the image is lit by the probes' level
 *  (the blue noise they read is asked beside them, `askBlueNoise`): the kernels compile off the frame (`track`) and the image is
 *  drawn without the probes meanwhile, never compiling a kernel itself. While the session wakes for the bounce's code
 *  (`WebgpuBounceState.waking`), its images the module off's, they are asked by the bounce as asked (`bounceLitAhead`) —
 *  with the near occlusion's kernel where the diffuse grid or the reservoirs gather in their place, whose own
 *  are asked beside (`askGatherAhead`) —, so the image that wakes it casts them. Answers whether the kernels the image's
 *  gather reads have answered — made, or refused (`ViewProbeStore.reason`) —, or none is owed: what the waking waits
 *  for (`wakeBounce`). `closures`, whether for pixels of several closures: the record's, or a surface's to come. */
export function askViewProbes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  closures = (rt.gpu.surfaces?.closures ?? 1) > 1,
) {
  const { waking } = rt.bounce
  if (!bounceLitAhead(rt)) return true
  const source = indirectSourceOf(rt)
  // A bounced image the field or the reservoirs gather asks their occlusion's kernel as it encodes: nothing is read ahead of it.
  if (!waking && source !== 'probes') return true
  const store = viewProbeStoreOf(rt)
  const settings = store.read(rt.context)
  const kernels = viewProbeKernelsOf(store)
  if (source === 'probes') {
    const made = kernels.kernelsFor(device, settings, cacheLightOf(rt, device, settings), closures)
    return !!made || store.reason !== null
  }
  if (source !== 'field' && source !== 'reservoirs') return true
  const width = rt.gpu.targetSize[0]
  const occlusion =
    source === 'field' ? fieldOcclusionOf(settings) : reservoirOcclusionOf(settings, width)
  return !occlusion || !!kernels.occlusionFor(device, occlusion) || store.reason !== null
}

/** Whether the view's view probes still build their history: the last image cast them, the history is temporal, and fewer
 *  images were cast than the frames it holds at most — a quiet view is drawn again till then, not held on a history of one image —,
 *  or fewer than it takes the history to forget a change have passed since the view last changed (a texture tile landed, a light moved, a
 *  surface joined): the history follows the change by blending, it does not restart, and has taken it in only once the old light's share is
 *  under a display step (`imagesToForget`). Probes traced once in a period see the change over that many images: as many are waited for besides,
 *  the last of them traced with it. */
export function viewProbesSettling(rt: WebgpuPagesRuntime) {
  const view = rt.gpu.viewProbes,
    read = rt.bounce.screenSettings
  if (!view?.indirect || !read) return false
  const settings = read(rt.context)
  return (
    settings.values.viewProbeTemporal &&
    (view.frame < settings.maxFramesAccumulated ||
      imagesSinceChange(rt.run) <
        imagesToForget(settings.maxFramesAccumulated) + settings.tracePeriod - 1)
  )
}
