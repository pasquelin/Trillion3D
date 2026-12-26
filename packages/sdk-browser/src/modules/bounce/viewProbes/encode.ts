import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import { levelArgsAt } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import type { MeshStageRun } from '../../../lighting/bounce/screen/meshStage.ts'
import type { ViewProbeResources } from './resources.ts'
import { TRACE_MESH_GROUP, TRACE_MESH_LIST } from '../../../lighting/rays/meshTrace/stageLayout.ts'
import { resetProbeHitShading } from './hitShadedStage.ts'
import { encodeLitList } from '../../../lighting/rays/hit/listPasses.ts'
import { TRACE_TRACED_SCENE } from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import { encodeMoverList } from '../../../lighting/movers/moverList.ts'
import {
  type CastRun,
  type ViewProbeRun,
  PROBES_AT,
  TEXELS_AT,
  beginPass,
  dispatch,
  dispatchOver,
} from './encodeRun.ts'
import { encodeProbeOcclusion, resetYoungTiles, shadePixels } from './encodePixels.ts'

/** The placement: the uniform probes, which list the tiles with content, then the adaptive ones over those tiles — the samples a tile's uniform probes do not
 *  cover marked, each kept unless a sample of a lower rank covers it, then numbered in the order of the tiles and of the ranks (`placeWgsl.ts`) —, then the arguments of the kernels over the
 *  probes in use, then what the pixels ask of the probes' rays (`screenData`). */
function placeProbes(pass: GPUComputePassEncoder, run: CastRun) {
  const { geometry: g } = run.resources
  const { place } = run.groups
  const { pipelines } = run.kernels.place
  dispatch(pass, pipelines.placeUniform, place, ceilDiv(g.tilesX, 8), ceilDiv(g.tilesY, 8))
  if (g.maxAdaptive > 0) {
    // A thread a sample of each tile the uniform placement listed with content (`spTileHasContent`).
    const adaptive = run.kernels.adaptive.pipelines,
      group = run.groups.adaptive,
      { tiles } = run.resources
    dispatchOver(pass, adaptive.adaptiveMark, group, tiles, 0)
    dispatchOver(pass, adaptive.adaptiveSpawn, group, tiles, 0)
    dispatch(pass, pipelines.adaptiveNumber, place, 1, 1)
    dispatchOver(pass, adaptive.adaptiveWrite, group, tiles, 0)
  }
  dispatch(pass, pipelines.probeArgs, place, 1, 1)
  dispatchOver(
    pass,
    run.kernels.screenData.pipelines.screenData,
    run.groups.screenData,
    run.resources.args,
    PROBES_AT,
  )
}

/** The update of the probe cache the rays read and, with importance sampling, the directions the rays are traced in (`genRays`, where the light
 *  is the second half), from what the pixels asked of the probes (`screenData`, in the placement). */
function chooseRays(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, settings, resources } = run
  // The world probes about to be traced add up the lobes of the view probes round them, which their trace tiles follow.
  if (run.cache?.clearLobes(pass))
    dispatchOver(pass, kernels.rays.pipelines.scatterLobes, groups.rays, resources.args, PROBES_AT)
  if (run.cache?.encode(pass)) pass.setBindGroup(REFLECTION_GROUP, run.reflection)
  if (settings.values.viewProbeImportanceSampling)
    dispatchOver(pass, kernels.rays.pipelines.genRays, groups.rays, resources.args, PROBES_AT)
}

/** The meshes' fields stage: the first compaction over the list of the rays the screen left, then the trace over the list it made. */
function traceMeshes(pass: GPUComputePassEncoder, run: CastRun, meshes: MeshStageRun) {
  const { groups, resources } = run
  dispatchMeshStage(pass, meshes.compact, groups.traceScene, resources.sceneRays)
  dispatchMeshStage(pass, meshes.trace, groups.traceMeshScene(), resources.meshRays)
}

/** A half of the meshes' stage, over its group 0 `scene`, dispatched over the list `rays` holds. */
function dispatchMeshStage(
  pass: GPUComputePassEncoder,
  stage: MeshStageRun['trace'],
  scene: GPUBindGroup,
  rays: GPUBuffer,
) {
  pass.setPipeline(stage.pipeline)
  pass.setBindGroup(0, scene)
  pass.setBindGroup(TRACE_MESH_GROUP, stage.group)
  pass.setBindGroup(TRACE_MESH_LIST, stage.list)
  pass.dispatchWorkgroupsIndirect(rays, 0)
}

/** The scene's stage over the list of the rays the screen left: the march through the world field, the probe cache answering the
 *  rays it leaves; or, where the image casts them through the scene's triangles (`run.traced`), the movers' listing where a pose moved
 *  (`../../movers/moverList.ts`), that trace — group 2 the scene trace, the rays traced through the movers' clusters past their reach — and then
 *  the probe cache's answer to the rays it left (`traceFar`, over the march's group). The scene stages read the part of the reflection group
 *  that is theirs (`run.sceneReflection`), set before them and the whole group set back after, for the kernels that follow. */
function traceScene(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources, traced, meshes } = run
  const { sceneRays } = resources
  // The movers' list the traced stage reads (`spMoversReach`).
  if (run.movers) encodeMoverList(pass, run.movers)
  pass.setBindGroup(REFLECTION_GROUP, run.sceneReflection)
  if (traced) {
    pass.setPipeline(traced.pipeline)
    pass.setBindGroup(0, traced.groups[0])
    pass.setBindGroup(TRACE_TRACED_SCENE.group, traced.groups[1])
    pass.dispatchWorkgroupsIndirect(sceneRays, 0)
    if (run.hitShaded) encodeLitList(pass, run.hitShaded, sceneRays)
    dispatchOver(pass, kernels.traceScene.pipelines.traceFar, groups.traceScene, sceneRays, 0)
  } else {
    if (meshes) traceMeshes(pass, run, meshes)
    dispatchOver(pass, kernels.traceScene.pipelines.traceScene, groups.traceScene, sceneRays, 0)
  }
  pass.setBindGroup(REFLECTION_GROUP, run.reflection)
}

/** The stage a pass of the frame added, over its part of the scene stage's group 0 and the whole reflection group the pass holds. */
function addedStage(pass: GPUComputePassEncoder, run: ViewProbeRun, cast: CastRun) {
  if (!run.stage) return
  pass.setPipeline(run.stage.pipeline)
  pass.setBindGroup(0, cast.groups.addedStageScene())
  run.stage.encode(pass)
}

/** The levels of the gathered radiance with their border: the finest level's border fixed up from the filtered radiance, then, where the gather holds
 *  more than one level (`viewProbeGatherNumMips`), each coarser level the mean of the one before; each over the texels of the probes on a lit
 *  surface, at the arguments of its level (`probeArgs`). */
function gatherLevels(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources } = run
  const { args } = resources
  dispatchOver(pass, kernels.fixup.pipelines.fixup, groups.fixup, args, levelArgsAt(0))
  for (let at = 0; at < kernels.mips.length; at++)
    dispatchOver(pass, kernels.mips[at]!.pipelines.mip, groups.mips[at], args, levelArgsAt(at + 1))
}

/** The trace of the rays — the screen's stage, which lists the rays it left, the scene's over that list: the near trace, then the probe
 *  cache for the share of a ray it leaves —, then the filter: the composite into the octahedron, the spatial passes, the conversion to
 *  what the pixels read and the levels of the filtered radiance. */
function traceAndFilter(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, settings, resources } = run
  const { args } = resources
  dispatchOver(pass, kernels.traceScreen.pipelines.traceScreen, groups.traceScreen, args, PROBES_AT)
  traceScene(pass, run)
  dispatchOver(pass, kernels.composite.pipelines.composite, groups.composite, args, PROBES_AT)
  for (let k = 0; k < settings.spatialFilterPasses; k++)
    dispatchOver(pass, kernels.spatial.pipelines.spatialFilter, groups.spatial[k], args, TEXELS_AT)
  dispatchOver(pass, kernels.convert.pipelines.convert, groups.convert, args, PROBES_AT)
  gatherLevels(pass, run)
}

/** The run over the probes of each run (`castOf`), written over at each placement. */
const casts = new WeakMap<ViewProbeRun, CastRun>()

/** The run over the probes, at the placement: the run's own fields, its kernels and groups over the probes, in the record the run keeps. */
function castOf(run: ViewProbeRun): CastRun {
  let cast = casts.get(run)
  if (!cast) casts.set(run, (cast = {} as CastRun))
  cast.resources = run.resources
  cast.reflection = run.reflection
  cast.sceneReflection = run.sceneReflection
  cast.settings = run.settings
  cast.closures = run.closures
  cast.cache = run.cache
  cast.traced = run.traced
  cast.hitShaded = run.hitShaded
  cast.occlusionTriangles = run.occlusionTriangles
  cast.closureTiles = run.closureTiles
  cast.meshes = run.meshes
  cast.stage = run.stage
  cast.movers = run.movers
  cast.kernels = run.kernels.cast
  cast.groups = run.groups.cast
  return cast
}

/** @internal The lists of the rays the screen leaves and of those the meshes' stage traces, each emptied by a copy of the head `listHead` holds. */
export function resetRayLists(
  encoder: Pick<GPUCommandEncoder, 'copyBufferToBuffer'>,
  resources: Pick<ViewProbeResources, 'listHead' | 'sceneRays' | 'meshRays'>,
) {
  encoder.copyBufferToBuffer(resources.listHead, 0, resources.sceneRays, 0, 16)
  encoder.copyBufferToBuffer(resources.listHead, 0, resources.meshRays, 0, 16)
}

/**
 * THE FIRST HALF OF AN IMAGE OF THE VIEW PROBES, in a compute pass of its own: the list of the rays the screen leaves emptied, then
 * the placement and what the pixels ask of the probes' rays. The answer is the run of the probes placed, which `encodeProbeTrace` takes. What follows the placement — the probe pool's marks of the cells the probes stand in,
 * in passes of its own — is encoded between the two.
 */
export function encodeProbePlacement(encoder: GPUCommandEncoder, run: ViewProbeRun) {
  const cast = castOf(run)
  resetRayLists(encoder, run.resources)
  // The count of the probes the placement lists on a lit surface (`spWriteProbe`), emptied by the head's first word before its threads add to it.
  encoder.copyBufferToBuffer(run.resources.listHead, 0, run.resources.counts, 4, 4)
  // The list of the tiles with content, emptied by the head, before the uniform placement fills it.
  encoder.copyBufferToBuffer(run.resources.listHead, 0, run.resources.tiles, 0, 16)
  // The list of the tiles of pixels the pixels' passes run over, its memory behind its entries kept.
  encoder.copyBufferToBuffer(run.resources.listHead, 0, run.resources.pixelList, 0, 16)
  // The list of the tiles of the near occlusion, which its first closure's pass runs over.
  encoder.copyBufferToBuffer(run.resources.listHead, 0, run.resources.occlusionList, 0, 16)
  if (run.hitShaded) resetProbeHitShading(encoder, run.hitShaded)
  const pass = beginPass(encoder, run.reflection)
  restoreSetAside(pass, run)
  placeProbes(pass, cast)
  pass.end()
  return cast
}

/** @internal The words the last image's young history's filter set aside, laid back over the history this image's temporal pass reads, for every
 *  closure, over the list of the last image's young tiles (emptied after, before this image's temporal passes fill it again). */
function restoreSetAside(pass: GPUComputePassEncoder, run: ViewProbeRun) {
  const pipeline = run.kernels.youngCopy.pipelines.youngCopy
  dispatchOver(pass, pipeline, run.groups.restore, run.resources.young, 0)
  const sets = run.resources.closures?.sets
  if (sets)
    for (let at = 0; at < sets.length; at++)
      dispatchOver(pass, pipeline, run.groups.closures[at]!.restore, sets[at]!.young, 0)
}

/**
 * THE SECOND HALF OF AN IMAGE OF THE VIEW PROBES, in two compute passes, a third before them when
 * the near occlusion or the classification of the first closure's tiles is on
 * (`encodeProbeOcclusion`), which read nothing the trace writes and write nothing it reads: the
 * choice of the rays, the trace and the filter; then
 * the integration of the probes the pixels read (over the tiles classified) and the temporal pass,
 * which blends it. The reflection group — the depth
 * pyramid, the last lit image, the lighting's view — is group 1 of every kernel. The kernels over the probes are dispatched over the
 * rows of the list of the probes on a lit surface (`probeArgs`), the scene's over the rays listed. The result is the history of this image's turn
 * (`ViewProbeResources.history`), which the lighting reads, the young history's filtered words laid over it where the temporal pass set
 * them aside, the young tiles' lists emptied before the pass. `cast` is the run of the probes the placement answered.
 */
export function encodeProbeTrace(encoder: GPUCommandEncoder, run: ViewProbeRun, cast: CastRun) {
  resetYoungTiles(encoder, run.resources)
  encodeProbeOcclusion(encoder, run, cast)
  const pass = beginPass(encoder, run.reflection)
  chooseRays(pass, cast)
  traceAndFilter(pass, cast)
  addedStage(pass, run, cast)
  pass.end()
  const pixels = beginPass(encoder, run.reflection)
  shadePixels(pixels, run, cast)
  for (let closure = 1; closure < run.closures; closure++) shadePixels(pixels, run, cast, closure)
  pixels.end()
}
