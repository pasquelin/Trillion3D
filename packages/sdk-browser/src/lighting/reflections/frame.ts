import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { imagesSinceChange, noiseFrame } from '../../frame/render/noiseFrame.ts'
import { imagesToForget } from '../bounce/screen/historyReady.ts'
import { skyBackdropWanted } from '../../frame/render/skyBackdrop.ts'
import { skyDrawn } from '../../frame/render/skyRoots.ts'
import { fromUnorm8, srgbToLinear } from '../../../../math/src/color/color.ts'
import { frontStamp } from './frontLayer.ts'
import { firstPersonBoundsOf } from './firstPersonBounds.ts'
import type { ScreenReflection } from './gpu.ts'
import {
  reflectionField,
  reflectionGroup,
  reflectionHitGroup,
  reflectionLightView,
} from './group.ts'
import { readableCache } from './hitCards.ts'
import { hardwareReflections, reflectionSceneRays } from './hardware.ts'
import { followReflectionLight } from './reflectionStages.ts'
import { surfaceCacheLightOf } from '../surfaceCache/light.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { rayFogReadOf } from './rayFog.ts'
import { mirrorRaysOf } from '../surfaceCache/lighting/surfaceLighting.ts'
import { stageReflectionImage } from './image.ts'
import { holdLitImage, vectorsReach } from './litImage.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { demandSurfaceCache, litFieldReach, surfaceHitReads } from '../surfaceCache/frame.ts'
import { mostClosures } from '../../frame/prepare/closures.ts'
import { encodeReflectionTrace, type ClosureInputs } from './trace/traceEncode.ts'
import { closureTilesOf } from '../../visibility/closureTiles/closureTiles.ts'
import { fieldBandOf, reflectionMeshesOf } from './trace/meshes.ts'
import { radianceCacheStage } from './radianceCache/stage.ts'
import { screenProbeVectors } from '../bounce/screen/vectorSource.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { reflects } from '../../frame/backend/state/viewOverrides.ts'
import { waterFrontOf } from '../../blend/water/waterReflection.ts'
import { layerMotionTarget, layersOwnMotion, noLayerMotion } from '../../blend/layerMotionHeld.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { blueNoiseNow, noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { hitLightingFits, hitLightingRun } from './hitLighting/stage.ts'
import { lightGridOf } from '../rays/lightGrid/lightGridFrame.ts'
import { lightFunctionResources } from '../lightFunction/frame.ts'
import { lightProfileResources } from '../lightProfile/frame.ts'
import { lightProfileStandIn } from '../lightProfile/profileStandIn.ts'
import { usedAxis } from './grids.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { moverListBuffer, moverListRun } from '../movers/moverList.ts'

/** The device offset this image's view-projection is shifted by (`jitterViewProjection`): the
 *  render jitter (`taaRenderJitter`) over the target's size, none when the image is drawn steady; the
 *  scratch tuple it fills is the one every image returns. */
const NO_JITTER = [0, 0] as const
const jitter: [number, number] = [0, 0]
/** The world's background a ray that meets no surface reaches where no sky light shines (`ReflectionView.background`), made again each image in
 *  this one array: what the screen shows where nothing is drawn — the clear colour as scene radiance, as the lighting writes it
 *  (`surfaceColourMain`) —, black where a sky is drawn, which the background does not show. */
const background = new Float32Array(3)
function backgroundOf(rt: WebgpuPagesRuntime) {
  const sky = skyBackdropWanted(rt) || skyDrawn(rt)
  const packed = rt.run.clearColor
  for (let k = 0; k < 3; k++)
    background[k] = sky ? 0 : srgbToLinear(fromUnorm8((packed >> (16 - 8 * k)) & 0xff))
  return background
}

function jitterOf(rt: WebgpuPagesRuntime): readonly [number, number] {
  const [x, y] = taaRenderJitter(rt, jitter)
  if (x === 0 && y === 0) return NO_JITTER
  const { targetSize } = rt.gpu
  jitter[0] = (2 * x) / targetSize[0]
  jitter[1] = (2 * y) / targetSize[1]
  return jitter
}

/** The blocks of pixels the surfaces trace, the grid they use and the surfaces that reconstruct: the scratch tuples every image fills for the trace (`traceReflections`), which keeps none of them. */
const blocks: [number, number] = [0, 0]
const usedBlocks: [number, number] = [0, 0]
const reconstructs: [boolean, boolean] = [false, false]

/** The sphere that holds the first-person stand-ins, the scratch every image fills (`firstPersonBoundsOf`). */
const firstPerson = new Float64Array(4)
/** The global field's band over a surface, the scratch every image fills (`fieldBandOf`). */
const fieldBand: [number, number] = [0, 0]

/** What the traced reflections of the closures past the first read of the frame, filled in place for the trace (`traceReflections`). */
const closureInputs = frameRecord({
  surfaces: undefined,
  tiles: undefined,
} as unknown as ClosureInputs)

/** Stages the image's reflection view (`stageReflectionImage`), which the trace and the forward
 *  programs read: `traced`, whether the trace runs this image; unchanged, nothing is sent. */
function writeFrame(
  rt: WebgpuPagesRuntime,
  reflection: ScreenReflection,
  settings: ReflectionSettings,
  traced: boolean,
) {
  const { gpu, run } = rt,
    { frame } = reflection
  frame.size = gpu.targetSize
  frame.depthDrawn = run.depthDrawn
  frame.frameIndex = noiseFrame(rt)
  frame.eye = run.gate.cam.eye
  frame.preExposure = preExposureOf(rt).now
  frame.exposure = preExposureOf(rt).exposure
  frame.firstPerson = firstPersonBoundsOf(rt, firstPerson)
  // The view was cut, or the image the lit image was drawn at is not the one before: nothing of it describes this image, the history starts again.
  const { held } = reflection.lit
  const revision = run.gate.temporalRevision
  frame.historyCut =
    revision !== reflection.revision ||
    (held.valid && !cameraSeen(previousCameraOf(rt), reflection.litFrame))
  reflection.revision = revision
  // The depth the last trace kept is the lit image's, where it is the same image.
  frame.depthKept = held.valid && reflection.depthImage === held.image
  frame.jitter = jitterOf(rt)
  // The view of the stages drawn: each stage writes its colour in place of its ray's light (`stageViewWgsl.ts`).
  frame.stageView = run.diagnostic === 'reflection-stages'
  // The engine's own stillness of the image, the velocity stage's, measured this image before the lighting (`imageStill`).
  const velocity = gpu.velocity
  frame.still = !!velocity?.measured && velocity.still
  // Whether something in the image moves by itself (`imageMovers`): none measured, it may.
  frame.movers = !velocity?.measured || velocity.movers
  // Whether a see-through surface moves by itself (`layerMovers`): none measured, one may; and where one does, whether the
  // layers' motion the last image drew tells each pixel's (`layersOwnMotion`).
  frame.layerMovers = !velocity?.measured || velocity.layerMovers
  frame.layersOwn = layersOwnMotion(rt)
  // The movers' list of the image where it traces and accumulates (`moverListRun`: a pose moved, the list is made before the meshes' fields
  // stage and the accumulation read it), which the view tells them of; none elsewhere, and nothing of it is read.
  reflection.inputs.moverRun =
    traced && settings.temporal ? moverListRun(rt, reflection.device) : undefined
  frame.moversListed = !!reflection.inputs.moverRun
  // The transparents' front surface, answered where this very image's pass wrote it (`encodeFrontPass`).
  frame.front = traced && reflection.front.reflected === frontStamp(run.frame)
  // The depth bias the hits of rays through the scene's triangles read the cards with, from the scene trace the lighting made for the image.
  frame.cardDepthBias = mirrorRaysOf(rt.surfaceCache?.lighting, run.frame)?.depthBias
  frame.fieldReach = rt.surfaceCache ? litFieldReach(rt, rt.surfaceCache) / CM : 0
  frame.background = backgroundOf(rt)
  // The field's band over a surface, which the meshes' fields stage traces a ray through for a hit: where the scene stage marches the field, not
  // where its rays go through the scene's triangles.
  const marched = settings.marchesField && !reflectionSceneRays(rt, settings)
  frame.fieldBand = fieldBandOf(rt.distanceFields?.settings, marched, fieldBand)
  frame.settings = settings
  frame.hitUnlit = false
  stageReflectionImage(reflection, frame)
  reflection.stagedFrame = run.frame
}

/**
 * The depth pyramid's trace layers — the nearest and, with the planes, the finished depth's farthest —
 * which the readers of the whole depth read: the direct lights' contact rays (`lighting/shadows/vsm/`)
 * and the reflections' trace both walk them with the screen march (`visibility/hiz/gpu/screenMarch.ts`).
 * They are built with the culling layer, in the visibility's last build
 * (`../../visibility/passes/passes.ts`), from the opaque depth: here only the frame words go up. With
 * `hizFoldTransparents` the build is made again here (`GpuHiz.encodeFull`), in one compute pass after this image's
 * front pass wrote the transparents' covering depth into level 0's front layer (`frontLayer.ts`),
 * which it folds in where the pass drew this image — its frame word up.
 * The settings decide what the layers hold: `hizTrace` — the planes' corners and the finished
 * depth's farthest, or the closest depth of each texel's centre — and `hizFoldTransparents` — the
 * transparent surfaces folded into them, or the opaque depth alone (`hizOptions.ts`).
 */
export function encodeDepthPyramid(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { gpu, vis, run } = rt,
    hiz = vis.gpuHiz,
    reflection = gpu.reflection
  if (!hiz) return
  // An image whose front pass drew none, a scene that lost its last transparent: the word down, so no
  // reader folds the last glass; and down while the setting leaves the transparents out.
  const folds = readHizSetting(rt, 'hizFoldTransparents')
  hiz.front(folds && reflection?.front.drawn === frontStamp(run.frame))
  hiz.planes(readHizSetting(rt, 'hizTrace') === 'planes')
  // The pass is the view's reflection's, made with the surfaces every lit image draws.
  if (!folds || !run.depthDrawn || !reflection) return
  hiz.encodeFull(reflection.depthPass.begin(encoder))
  reflection.depthPass.end()
}

/** The depth pyramid's resources where this image built its finished-depth layers from the opaque
 *  depth alone — after the raster's rest pass; the fog's furthest depth is read from them —, none where the image drew no depth or its transparents' front is folded into
 *  them: a cell behind a pane is not hidden. */
export function opaquePyramidOf(rt: WebgpuPagesRuntime) {
  const { gpu, vis, run } = rt,
    reflection = gpu.reflection
  if (!run.depthDrawn || !reflection || reflection.front.drawn === frontStamp(run.frame)) return
  return vis.gpuHiz?.depth()
}

/** Binds what the trace reads into the inputs of `reflection`; the surface cache whose feedback the main
 *  view's trace writes, none for another view. */
function bindTraceInputs(
  rt: WebgpuPagesRuntime,
  reflection: ScreenReflection,
  settings: ReflectionSettings,
  surfaces: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>,
  light: LightAtlasFormat,
) {
  const { gpu, lights } = rt
  const views = surfaces.views()
  const { inputs } = reflection
  inputs.flags = views[3]
  inputs.normals = views[1]
  inputs.lobes = surfaces.lobesView
  inputs.closureNormals = surfaces.closureNormals
  inputs.lights = lights.buffer!
  inputs.fog = rayFogReadOf(gpu, gpu.deferred!.placeholders)
  inputs.field = reflectionField(rt)!
  // The rays marched through the field read the surface cache for their hits, and the main view's write what they
  // would have read finer (`feedbackBuffer.ts`).
  const cache = settings.marchesField ? readableCache(rt) : undefined
  if (settings.marchesField) demandSurfaceCache(rt)
  const writes = rt.views.active === rt.views.main ? cache : undefined
  writes?.feedback.begin(writes.cache, gpu.targetSize, rt.surfaceCache?.lighting?.begunFeedback)
  inputs.hit = surfaceHitReads(rt, reflection.device, undefined, light).hit
  // The hit lighting reads the light functions and profiles as the bounce's lights do (`lightFunctionBounce`).
  inputs.lightFunction =
    lightFunctionResources(rt, 'lightFunctionBounce') ?? gpu.deferred!.placeholders.lightFunction
  inputs.lightProfile = lightProfileResources(rt) ?? lightProfileStandIn(reflection.device)
  // The vectors are this image's motion since the image before: read only against that image's history.
  const reach = vectorsReach(reflection.lit.held, reflection.frame.image ?? NEVER_SEEN)
  inputs.vectors = (reach && screenProbeVectors(rt)) || reflection.noVectors
  inputs.layerMotion = layerMotionTarget(rt) ?? noLayerMotion(reflection.device)
  // The movers' list the accumulation binds, the runtime's one whoever reads it; read only where the view says this image listed it.
  inputs.movers = moverListBuffer(rt, reflection.device)
  // The blue noise a ray's direction is drawn from (`blueNoiseNow`): the device's texture, holding
  // the stand-in until its file lands.
  blueNoiseNow(reflection.device)
  inputs.blue = noiseViewOn(reflection.device)
  return writes
}

/** What the trace of an image's reflections needs of the view staged for it (`stageReflections`). */
interface StagedReflections {
  reflection: ScreenReflection
  stages: NonNullable<WebgpuPagesRuntime['vis']['reflectionPipelines']>
  depth: NonNullable<ReturnType<NonNullable<WebgpuPagesRuntime['vis']['gpuHiz']>['depth']>>
  lightView: NonNullable<ReturnType<typeof reflectionLightView>>
  surfaces: NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>
  settings: ReflectionSettings
}

/**
 * The image's reflection view, staged before the screen probes, which read it (`stageReflections`), and the image's reflections traced after them
 * (`traceReflections`), before its lighting, as the probes' light is what they read: the view uniform, then one compute pass — both
 * surfaces' rays, traced a pixel each, reused and accumulated (`trace/trace.ts`) into the reflection target the
 * resolve reads and the front radiance the forward fragments read, when the image is lit, its field
 * read from the bounce cascades, its hits from the surface cache. What the lighting's view holds of the image — its
 * inverse view-projection, the eye, the exposure, the display curve, the background — the trace
 * reads there (`gpu.deferred.update`, written before the image is submitted). Every lit image traces
 * and accumulates, still or moving: a still view is how the history fills, a moving one how it
 * follows. A view that shows no lit image (`drawsLit`), or that does not `reflecting`, traces none (the view is still staged:
 * the screen probes and the translucency's light read it), and makes no grid for it.
 * Staged here: the view, whether the image traces or not, and what the trace needs where it does (none else).
 */
export function stageReflections(
  rt: WebgpuPagesRuntime,
  reflecting: boolean,
): StagedReflections | undefined {
  const { gpu, vis, lights, run } = rt,
    reflection = gpu.reflection,
    stages = vis.reflectionPipelines,
    hiz = vis.gpuHiz,
    depth = hiz?.depth(),
    lightView = reflectionLightView(rt)
  // This image traces nothing until its trace says so (`census.copy`).
  reflection?.census.idle()
  if (!reflection || !stages || !lightView) {
    // No reflection, no look: the view goes back to the plain light rather than keep the last one written.
    gpu.deferred?.setReflectionLook(1, 1)
    return undefined
  }
  // The target and the closures' sides follow the closures a pixel of the record holds.
  if (gpu.surfaces) gpu.targetBytes += reflection.follow(gpu.surfaces.closures)
  // The kernels follow the format the surface cache's final light is stored in.
  followReflectionLight(
    vis,
    reflection.device,
    rt.setup.reflectionStatistics,
    surfaceCacheLightOf(rt, reflection.device),
  )
  // What a ray may spend and which stages run, from the session's settings (`settings.ts`): the `'off'` level traces nothing.
  const settings = reflection.settings(rt.context, waterFrontOf(rt))
  // The look of the light a surface reflects, which the lighting's passes read in the view whether this image traces or not.
  gpu.deferred?.setReflectionLook(settings.contrast, settings.specularScale)
  const surfaces = gpu.surfaces,
    deferred = gpu.deferred,
    traced =
      settings.enabled &&
      reflecting &&
      wantsContractLighting(rt) &&
      drawsLit(run.diagnostic) &&
      !!surfaces &&
      !!lights.buffer &&
      !!deferred
  // Every image whose radiance is built is staged, reflecting or not.
  writeFrame(rt, reflection, settings, traced)
  if (!hiz || !depth || !traced) return undefined
  return { reflection, stages, depth, lightView, surfaces, settings }
}

/** The frame's inputs of the traced reflections of the closures past the first: the surface record and the closure tiles, none for a record of one closure or while no surface of the scene has several (`mostClosures`): their flags, classification and layers are then left alone. */
function closuresOf(rt: WebgpuPagesRuntime, surfaces: ClosureInputs['surfaces']) {
  if (!(surfaces.closures > 1) || mostClosures(rt) < 2) return undefined
  closureInputs.surfaces = surfaces
  closureInputs.tiles = closureTilesOf(rt)
  return closureInputs
}

/** The image's reflections traced, over the view it staged (`stageReflections`) and the vectors the screen probes made of this image. */
export function traceReflections(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  staged: StagedReflections | undefined,
) {
  if (!staged) return
  const { reflection, stages, depth, lightView, surfaces, settings } = staged
  // No ask stands from an image that threw before this trace ended: the one fold at the image's end reads only the ask of the trace that completed.
  reflection.litAsk.set = false
  const writes = bindTraceInputs(rt, reflection, settings, surfaces, stages.light)
  const group = reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt))
  // Where the scene has acceleration structures the scene stage's rays go through its triangles; else they are marched through the field.
  // The grid this image uses, and whether its hit lighting fits the device (neither the scene stage's program nor its hits' records carry the hit lighting's word where it does not).
  const size = rt.gpu.targetSize
  blocks[0] = settings.block
  blocks[1] = settings.blockY
  const grid = usedBlocks
  grid[0] = usedAxis(size[0], settings.block, settings.frontBlock[0])
  grid[1] = usedAxis(size[1], settings.blockY, settings.frontBlock[1])
  reconstructs[0] = settings.reconstruction
  reconstructs[1] = settings.frontReconstruction
  const lit =
    !!reflectionSceneRays(rt, settings) && hitLightingFits(reflection.device, settings.hit, grid)
  const hardware = hardwareReflections(rt, reflection, settings, stages.light, lit)
  reflection.inputs.rays = hardware?.rays
  const hitRun = hitLightingRun(
    reflection,
    settings.hit,
    hardware?.rays,
    stages.light,
    lit && hardware?.rays
      ? reflectionHitGroup(reflection, depth, lightView, skyLightReadOf(rt))
      : undefined,
    lightGridOf(rt.gpu, reflection.device),
    rt.lights.store,
    rt.run.frame,
  )
  // The scene stage made with the hit lighting's code while its kernels compile: the view tells it nothing is lit this image, so it meets no translucent surface and marks no hit.
  if (lit && hardware && !hitRun) {
    reflection.frame.hitUnlit = true
    reflection.writeView(reflection.frame, reflection.lit.held)
  }
  // The rays count this image's alone: the counters emptied before the trace, copied after it.
  reflection.census.clear(encoder)
  // The meshes' fields stage of the opaque rays (`trace/meshes.ts`): none while the trace is off.
  const meshes = reflectionMeshesOf(
    rt,
    reflection.device,
    encoder,
    reflection.meshes,
    stages,
    settings,
    reflection.frame.viewProjection,
    reflection.grids.meshRays,
  )
  encodeReflectionTrace(
    encoder,
    reflection,
    stages,
    reflection.inputs,
    group,
    size,
    blocks,
    settings.frontBlock,
    grid,
    reconstructs,
    !!reflection.frame.front,
    hardware?.stage,
    meshes,
    radianceCacheStage(rt, reflection, reflection.inputs, settings),
    hitRun,
    closuresOf(rt, surfaces),
  )
  reflection.depthImage = reflection.frame.image ?? NEVER_SEEN
  reflection.census.copy(encoder, rt.run.frame)
  writes?.feedback.end(encoder, writes.cache)
  // A copy: the scratch grid is the module's, refilled by the next runtime's trace before this image's fold reads the ask.
  const ask = reflection.litAsk
  ask.set = !!lit
  if (lit) {
    ask.grid[0] = grid[0]
    ask.grid[1] = grid[1]
    ask.vertices = settings.hit.vertices
  }
}

/** The grids' keeping windows, folded once at the end of every image the grids live — traced, screen-marched or staged for none —, with what the image's trace asked of the hit lighting's state (`litAsk`, none where it did not run): the state and the hits' buffer of each surface are let go once a window of images has asked for less than they hold. */
export function keepReflectionGrids(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  if (!reflection) return
  const { litAsk } = reflection
  const ask = litAsk.set ? litAsk : undefined
  reflection.grids.keepLit(rt.run.frame, ask)
  reflection.front.grids.keepLit(rt.run.frame, ask)
  // The grids of a closure past the first exist once it was traced.
  for (const side of reflection.closureSides?.sides ?? [])
    if (side.written) side.grids.keepLit(rt.run.frame, ask)
  litAsk.set = false
}

/** Whether the reflections have a lit image to keep: an image they staged (`stageReflections` told its
 *  view of it). */
const holdsLit = ({ gpu, vis }: WebgpuPagesRuntime) =>
  !!vis.reflectionPipelines && !!gpu.hdrTexture && !!gpu.deferred

/** Whether this image's lit colour is kept for the next image's reflections (`holdReflectionImage`),
 *  so that what is composed onto it is what they read. */
export const keepsLitImage = (rt: WebgpuPagesRuntime) =>
  !!rt.gpu.reflection && holdsLit(rt) && reflects(rt.views.active.overrides)

/** @internal The images the view's reflections take to forget a change: those their history, at the setting's images, takes to
 *  forget it to under a display step (`imagesToForget`, `ReflectionView.forgetImages`), where the image they last staged traced them
 *  (`traceReflections`, the rank of its depth that image's) with their history on; none else. Read by `reflectionsSettling`, and by
 *  name by `frame/restGridHorizons.fixture.ts`. */
export function reflectionImagesToForget(reflection: ScreenReflection | undefined) {
  if (!reflection) return 0
  const { frame } = reflection
  return reflection.depthImage === frame.image && frame.settings?.temporal === true
    ? imagesToForget(frame.settings.historyFrames)
    : 0
}

/** Whether the view's reflections still follow its last change: fewer images have passed since it than they take to forget it
 *  (`reflectionImagesToForget`). A history keeps the setting's images until it has stood settled that long (`temporalPixel`): a view
 *  held sooner keeps for ever what the camera's motion left in it, which a world opened on the view does not show. */
export const reflectionsSettling = (rt: WebgpuPagesRuntime) =>
  imagesSinceChange(rt.run) < reflectionImagesToForget(rt.gpu.reflection)

/** The image's lit colour is kept, once every surface drew into it and before the temporal resolve
 *  reads it: what the next image's reflections reproject their hits into, read as it is, the lit
 *  image once the image is encoded (`adoptLitImage`). */
export function holdReflectionImage(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  if (!reflection || !holdsLit(rt)) return
  const { frame } = reflection
  reflection.litFrame = rt.run.frame
  holdLitImage(
    reflection.lit,
    frame.viewProjection,
    frame.size,
    frame.preExposure,
    frame.jitter,
    frame.image,
  )
}
