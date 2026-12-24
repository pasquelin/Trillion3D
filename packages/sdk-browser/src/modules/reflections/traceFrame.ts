import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ScreenReflection } from '../../lighting/reflections/gpu.ts'
import type { StagedReflections } from '../../lighting/reflections/frame.ts'
import {
  reflectionField,
  reflectionGroup,
  reflectionHitGroup,
} from '../../lighting/rays/view/group.ts'
import { readableCache } from '../../lighting/reflections/hitImprints.ts'
import { hardwareOwnRays, hardwareReflections } from './hardware.ts'
import { ownRaysRun } from './trace/ownRaysWgsl.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { rayFogReadOf } from '../../lighting/rays/view/rayFog.ts'
import { vectorsReach } from '../../lighting/reflections/litImage.ts'
import { NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import { demandSurfaceAtlas, surfaceHitOf } from '../../lighting/surfaceAtlas/frame.ts'
import { mostClosures } from '../../frame/prepare/closures.ts'
import { encodeReflectionTrace, type ClosureInputs } from './trace/traceEncode.ts'
import { closureTilesOf } from '../../visibility/closureTiles/closureTiles.ts'
import { reflectionFrontMeshesOf, reflectionMeshesOf } from './trace/meshes.ts'
import { probeCacheStage } from './probeCache/stage.ts'
import { viewProbeVectors } from '../../lighting/bounce/screen/vectorSource.ts'
import { layerMotionTarget, noLayerMotion } from '../../blend/layerMotionHeld.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { blueNoiseNow, noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { moverListBuffer } from '../../lighting/movers/moverList.ts'
import { hitShadingFits, hitShadingRun } from './hitShading/stage.ts'
import { lightGridOf } from '../../lighting/rays/lightGrid/lightGridFrame.ts'
import { lightPatternResources } from '../lightPatterns/engine.ts'
import { lightProfileResources } from '../lightProfiles/engine.ts'
import { lightProfileStandIn } from '../../lighting/lightProfile/profileStandIn.ts'
import { usedAxis } from '../../lighting/reflections/grids.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { FLAGS_VIEW, viewOf } from '../../materials/surface/surfaceOutputs.ts'

/** The blocks of pixels the surfaces trace, the grid they use and the surfaces that reconstruct: the scratch tuples every image fills for the trace (`traceReflections`), which keeps none of them. */
const blocks: [number, number] = [0, 0]
const usedBlocks: [number, number] = [0, 0]
const reconstructs: [boolean, boolean] = [false, false]

/** The place of the normal and roughness in the surfaces' views (`SurfaceBuffer.views`). */
const NORMALS_VIEW = viewOf('normalRough')

/** What the traced reflections of the closures past the first read of the frame, filled in place for the trace (`traceReflections`). */
const closureInputs = frameRecord({
  surfaces: undefined,
  tiles: undefined,
} as unknown as ClosureInputs)

/** Binds what the trace reads into the inputs of `reflection`'s trace (`ReflectionTrace.inputs`); the surface atlas whose feedback the main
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
  const { inputs } = reflection.traced
  inputs.flags = views[FLAGS_VIEW]
  inputs.normals = views[NORMALS_VIEW]
  inputs.lobes = surfaces.lobesView
  inputs.closureNormals = surfaces.closureNormals
  inputs.lights = lights.buffer!
  inputs.fog = rayFogReadOf(gpu, gpu.deferred!.placeholders)
  inputs.field = reflectionField(rt)!
  // The rays marched through the field read the surface atlas for their hits, and the main view's write what they
  // would have read finer (`feedbackBuffer.ts`).
  const cache = settings.marchesField ? readableCache(rt) : undefined
  if (settings.marchesField) demandSurfaceAtlas(rt)
  const writes = rt.views.active === rt.views.main ? cache : undefined
  writes?.feedback.begin(
    writes.cache,
    gpu.targetSize,
    rt.run.gate,
    rt.surfaceAtlas?.lighting?.begunFeedback,
  )
  inputs.hit = surfaceHitOf(rt, reflection.device, light)
  // The hit shading reads the light patterns and profiles as the bounce's lights do (`lightPatternBounce`).
  inputs.lightPattern =
    lightPatternResources(rt, 'lightPatternBounce') ?? gpu.deferred!.placeholders.lightPattern
  inputs.lightProfile = lightProfileResources(rt) ?? lightProfileStandIn(reflection.device)
  // The vectors are this image's motion since the image before: read only against that image's history.
  const reach = vectorsReach(reflection.lit.held, reflection.frame.image ?? NEVER_SEEN)
  inputs.vectors = (reach && viewProbeVectors(rt)) || reflection.noVectors
  inputs.layerMotion = layerMotionTarget(rt) ?? noLayerMotion(reflection.device)
  // The movers' list the accumulation binds, the runtime's one whoever reads it; read only where the view says this image listed it.
  inputs.movers = moverListBuffer(rt, reflection.device)
  // The blue noise a ray's direction is drawn from (`blueNoiseNow`): the device's texture, holding
  // the stand-in until its file lands.
  blueNoiseNow(reflection.device)
  inputs.blue = noiseViewOn(reflection.device)
  return writes
}

/** The frame's inputs of the traced reflections of the closures past the first: the surface record and the closure tiles, none for a record of one closure or while no surface of the scene has several (`mostClosures`): their flags, classification and layers are then left alone. */
function closuresOf(rt: WebgpuPagesRuntime, surfaces: ClosureInputs['surfaces']) {
  if (!(surfaces.closures > 1) || mostClosures(rt) < 2) return undefined
  closureInputs.surfaces = surfaces
  closureInputs.tiles = closureTilesOf(rt)
  return closureInputs
}

/** What `hitShadingOf` answers, written in place each image. */
const hitShading = frameRecord({
  lit: false,
  hardware: undefined,
  hitRun: undefined,
  own: undefined,
} as {
  lit: boolean
  hardware: ReturnType<typeof hardwareReflections>
  hitRun: ReturnType<typeof hitShadingRun>
  own: ReturnType<typeof hardwareOwnRays>
})

/** This image's hit shading where it runs, over the opaque blocks `block` and the grid `grid` it uses: the
 *  scene trace and the compiled scene stage its rays are cast through (`hardwareReflections`), none where
 *  they are marched through the field; `lit`, whether the hit shading is asked and fits the device; and
 *  the kernels of the own rays of the outlines where the image casts them (`hardwareOwnRays`, of the stage's key). One
 *  record written in place, read within the image. */
function hitShadingOf(
  rt: WebgpuPagesRuntime,
  staged: StagedReflections,
  block: readonly [number, number],
  grid: readonly [number, number],
) {
  const { reflection, stages, depth, lightView, settings, sceneRays } = staged
  const { traced } = reflection
  const lit = !!sceneRays && hitShadingFits(reflection.device, settings.hit, grid)
  const hardware = hardwareReflections(traced, sceneRays, stages.light, lit)
  traced.inputs.rays = hardware?.rays
  const hitRun = hitShadingRun(
    traced,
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
  // The own rays of the outlines (`ownRaysRun`: the opaque blocks larger than a pixel), once their kernels landed: those of the scene stage's
  // key, which light each round's hits as the stage's are where the hit shading runs (`hitRun`). While its kernels compile nothing is lit
  // (`hitUnlit`), the own rays' hits no more than the grid's.
  const own =
    hardware && ownRaysRun(block, settings.frontBlock)
      ? hardwareOwnRays(hardware.rays, reflection.device, stages.light, lit)
      : undefined
  // The view, staged before the triangles' stage was asked, is told what it does this image: whether it runs, so that the sharp rays go to it
  // whole (`REFLECTION_SCENE_TRIANGLES`, `reflectionTrianglesWhole`) — never on an image it does not run, which would leave them unanswered —;
  // made with the hit shading's code while its kernels compile, that nothing is lit, so that it meets no translucent surface and marks no hit;
  // and whether it casts own rays, which the resolve reads only then (`REFLECTION_OWN_RAYS`).
  const frame = reflection.frame
  frame.sceneTriangles = !!hardware
  frame.hitUnlit = lit && !!hardware && !hitRun
  frame.ownRays = !!own
  if (frame.sceneTriangles) reflection.writeView(frame, reflection.lit.held)
  hitShading.lit = lit
  hitShading.hardware = hardware
  hitShading.hitRun = hitRun
  hitShading.own = own
  return hitShading
}

/** What the image's trace asked of the hit shading's state, recorded for the one fold at the image's end (`keepReflectionGrids`). */
function recordLitAsk(
  ask: { set: boolean; grid: [number, number]; vertices: number },
  lit: boolean,
  grid: readonly [number, number],
  vertices: number,
) {
  // A copy: the scratch grid is the module's, refilled by the next runtime's trace before this image's fold reads the ask.
  ask.set = lit
  if (!lit) return
  ask.grid[0] = grid[0]
  ask.grid[1] = grid[1]
  ask.vertices = vertices
}

/** The image's reflections traced, over the view it staged (`stageReflections`) and the vectors the view probes made of this image, into the trace's own state (`ReflectionTrace`). */
export function traceReflections(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  staged: StagedReflections | undefined,
) {
  if (!staged) return
  const { reflection, stages, depth, lightView, surfaces, settings } = staged
  const { traced } = reflection
  // No ask stands from an image that threw before this trace ended: the one fold at the image's end reads only the ask of the trace that completed.
  traced.litAsk.set = false
  const writes = bindTraceInputs(rt, reflection, settings, surfaces, stages.light)
  const group = reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt))
  // Where the scene has acceleration structures the scene stage's rays go through its triangles; else they are marched through the field.
  // The grid this image uses, and whether its hit shading fits the device (neither the scene stage's program nor its hits' records carry the hit shading's word where it does not).
  const size = rt.gpu.targetSize
  blocks[0] = settings.block
  blocks[1] = settings.blockY
  const grid = usedBlocks
  grid[0] = usedAxis(size[0], settings.block, settings.frontBlock[0])
  grid[1] = usedAxis(size[1], settings.blockY, settings.frontBlock[1])
  reconstructs[0] = settings.reconstruction
  reconstructs[1] = settings.frontReconstruction
  const { lit, hardware, hitRun, own } = hitShadingOf(rt, staged, blocks, grid)
  // The rays count this image's alone: the counters emptied before the trace, copied after it.
  reflection.census.clear(encoder)
  // The meshes' fields stage of the opaque rays (`trace/meshes.ts`): none while the trace is off.
  const meshes = reflectionMeshesOf(
    rt,
    reflection.device,
    encoder,
    traced,
    stages,
    settings,
    reflection.frame.viewProjection,
    traced.grids.meshRays,
  )
  // The panes' own, over the same grid, where the front surface is traced this image.
  const frontMeshes = reflection.frame.front
    ? reflectionFrontMeshesOf(
        rt,
        reflection.device,
        stages,
        settings,
        meshes,
        reflection.front.grids.meshRays,
      )
    : undefined
  encodeReflectionTrace(
    encoder,
    traced,
    stages,
    traced.inputs,
    group,
    size,
    blocks,
    settings.frontBlock,
    grid,
    reconstructs,
    !!reflection.frame.front,
    hardware?.stage,
    own,
    meshes,
    probeCacheStage(rt, traced, traced.inputs, settings),
    hitRun,
    closuresOf(rt, surfaces),
    frontMeshes,
  )
  reflection.depthImage = reflection.frame.image ?? NEVER_SEEN
  reflection.census.copy(encoder, rt.run.frame)
  writes?.feedback.end(encoder, writes.cache)
  recordLitAsk(traced.litAsk, lit, grid, settings.hit.vertices)
}

/** The grids' keeping windows, folded once at the end of every image the grids live — traced, screen-marched or staged for none —, with what the image's trace asked of the hit shading's state (`litAsk`, none where it did not run): the state and the hits' buffer of each surface are let go once a window of images has asked for less than they hold. */
export function keepReflectionGrids(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  if (!reflection) return
  const { traced } = reflection,
    { litAsk } = traced
  const ask = litAsk.set ? litAsk : undefined
  // Only the grids a trace made: a view never traced, or none since the module's start, makes none here.
  traced.peekGrids()?.keepLit(rt.run.frame, ask)
  reflection.front.grids.keepLit(rt.run.frame, ask)
  const sides = reflection.closureSides?.sides
  if (sides) for (const side of sides) side.peekGrids()?.keepLit(rt.run.frame, ask)
  litAsk.set = false
}
