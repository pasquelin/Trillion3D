import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { SCREEN_PROBE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { REFLECTION_GROUP } from '../../reflections/viewLayout.ts'
import { adaptiveWorkgroups, gatherMipSide } from './screenProbeLayout.ts'
import type { MeshStageRun } from './meshStage.ts'
import type { ScreenProbeResources } from './resources.ts'
import { TRACE_MESH_GROUP, TRACE_MESH_LIST } from './traceMeshWgsl.ts'
import { resetProbeHitLighting } from './hitLitStage.ts'
import { encodeLitList } from '../../reflections/hitLighting/listPasses.ts'
import { TRACE_TRACED_SCENE } from './traceTracedWgsl.ts'
import { encodeMoverList } from '../../movers/moverList.ts'
import {
  type CastRun,
  type ScreenProbeRun,
  PROBES_AT,
  TEXELS_AT,
  dispatch,
  dispatchOver,
} from './encodeRun.ts'
import { resetYoungTiles, shadePixels } from './encodePixels.ts'

/** The placement: the uniform probes, then the adaptive ones — the samples a tile's uniform probes do not
 *  cover marked, each kept unless a sample of a lower rank covers it, then numbered in the order of the tiles and of the ranks (`placeWgsl.ts`) —, then the arguments of the kernels over the
 *  probes in use, then what the pixels ask of the probes' rays (`screenData`). */
function placeProbes(pass: GPUComputePassEncoder, run: CastRun) {
  const { geometry: g } = run.resources
  const { place } = run.groups
  const { pipelines } = run.kernels.place
  dispatch(pass, pipelines.placeUniform, place, ceilDiv(g.tilesX, 8), ceilDiv(g.tilesY, 8))
  if (g.maxAdaptive > 0) {
    const [x, y] = adaptiveWorkgroups(g)
    dispatch(pass, pipelines.adaptiveMark, place, x, y)
    dispatch(pass, pipelines.adaptiveSpawn, place, x, y)
    dispatch(pass, pipelines.adaptiveNumber, place, 1, 1)
    dispatch(pass, pipelines.adaptiveWrite, place, x, y)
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

/** The update of the radiance cache the rays read and, with importance sampling, the directions the rays are traced in (`genRays`, where the light
 *  is the second half), from what the pixels asked of the probes (`screenData`, in the placement). */
function chooseRays(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, settings, resources } = run
  // The world probes about to be traced add up the lobes of the screen probes round them, which their trace tiles follow.
  if (run.cache?.clearLobes(pass))
    dispatchOver(pass, kernels.rays.pipelines.scatterLobes, groups.rays, resources.args, PROBES_AT)
  if (run.cache?.encode(pass)) pass.setBindGroup(REFLECTION_GROUP, run.reflection)
  if (settings.values.screenProbeImportanceSampling)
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

/** The scene's stage over the list of the rays the screen left: the march through the global distance field, the radiance cache answering the
 *  rays it leaves; or, where the image casts them through the scene's triangles (`run.traced`), that trace — group 2 the scene trace, the rays
 *  traced through the movers' clusters past their reach (listed before the screen stage, `traceAndFilter`) — and then
 *  the radiance cache's answer to the rays it left (`traceFar`, over the march's group). The scene stages read the part of the reflection group
 *  that is theirs (`run.sceneReflection`), set before them and the whole group set back after, for the kernels that follow. */
function traceScene(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources, traced, meshes } = run
  const { sceneRays } = resources
  pass.setBindGroup(REFLECTION_GROUP, run.sceneReflection)
  if (traced) {
    pass.setPipeline(traced.pipeline)
    pass.setBindGroup(0, traced.groups[0])
    pass.setBindGroup(TRACE_TRACED_SCENE.group, traced.groups[1])
    pass.dispatchWorkgroupsIndirect(sceneRays, 0)
    if (run.hitLit) encodeLitList(pass, run.hitLit, sceneRays)
    dispatchOver(pass, kernels.traceScene.pipelines.traceFar, groups.traceScene, sceneRays, 0)
  } else {
    if (meshes) traceMeshes(pass, run, meshes)
    dispatchOver(pass, kernels.traceScene.pipelines.traceScene, groups.traceScene, sceneRays, 0)
  }
  pass.setBindGroup(REFLECTION_GROUP, run.reflection)
}

/** The stage a pass of the frame added, over the scene stage's group 0 and the whole reflection group the pass holds. */
function addedStage(pass: GPUComputePassEncoder, run: ScreenProbeRun, cast: CastRun) {
  if (!run.stage) return
  pass.setPipeline(run.stage.pipeline)
  pass.setBindGroup(0, cast.groups.traceScene)
  run.stage.encode(pass)
}

/** The levels of the gathered radiance with their border: the finest level's border fixed up from the filtered radiance, then, where the gather holds
 *  more than one level (`screenProbeGatherNumMips`), each coarser level the mean of the one before. */
function gatherLevels(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources: r, settings } = run
  const { fixup } = kernels
  const { geometry: g } = r
  const side = (level: number) => gatherMipSide(g.gather, settings.gatherMips, level)
  const over = (level: number) =>
    [ceilDiv(g.tilesX * side(level), 8), ceilDiv(g.rows * side(level), 8)] as const
  dispatch(pass, fixup.pipelines.fixup, groups.fixup, ...over(0))
  kernels.mips.forEach((kernel, at) =>
    dispatch(pass, kernel.pipelines.mip, groups.mips[at], ...over(at + 1)),
  )
}

/** The trace of the rays — the build of the image's light changes, the screen's stage, which lists the rays it left, the scene's over that list: the near trace, then the radiance
 *  cache for the share of a ray it leaves —, then the filter: the composite into the octahedron, the temporal filter of the probes, the
 *  spatial passes, the conversion to what the pixels read and the levels of the filtered radiance. */
function traceAndFilter(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, settings, resources } = run
  const { args } = resources
  // The image's light changes every stage marks its hits by (`lightChangesWgsl.ts`), after the movers' listing it reads with the traced
  // stage (`spMoversReach`).
  if (run.movers) encodeMoverList(pass, run.movers)
  dispatch(pass, kernels.lightChanges.pipelines.listLightChanges, groups.lightChanges, 1, 1)
  dispatchOver(pass, kernels.traceScreen.pipelines.traceScreen, groups.traceScreen, args, PROBES_AT)
  traceScene(pass, run)
  dispatchOver(pass, kernels.composite.pipelines.composite, groups.composite, args, PROBES_AT)
  dispatchOver(pass, kernels.probeFilter.pipelines.probeFilter, groups.probeFilter, args, TEXELS_AT)
  for (let k = 0; k < settings.spatialFilterPasses; k++)
    dispatchOver(pass, kernels.spatial.pipelines.spatialFilter, groups.spatial[k], args, TEXELS_AT)
  dispatchOver(pass, kernels.convert.pipelines.convert, groups.convert, args, PROBES_AT)
  gatherLevels(pass, run)
}

/** The compute pass of the screen probes, its reflection group set: the group is group 1 of every kernel, set once a pass. */
function beginPass(encoder: GPUCommandEncoder, run: ScreenProbeRun) {
  const pass = encoder.beginComputePass({ label: SCREEN_PROBE_PASS })
  pass.setBindGroup(REFLECTION_GROUP, run.reflection)
  return pass
}

/** The run over the probes: made once an image, at its placement. */
const castOf = (run: ScreenProbeRun): CastRun => ({
  ...run,
  kernels: run.kernels.cast,
  groups: run.groups.cast,
})

/** @internal The lists of the rays the screen leaves and of those the meshes' stage traces, each emptied by a copy of the head `listHead` holds. */
export function resetRayLists(
  encoder: Pick<GPUCommandEncoder, 'copyBufferToBuffer'>,
  resources: Pick<ScreenProbeResources, 'listHead' | 'sceneRays' | 'meshRays'>,
) {
  for (const list of [resources.sceneRays, resources.meshRays])
    encoder.copyBufferToBuffer(resources.listHead, 0, list, 0, 16)
}

/**
 * THE FIRST HALF OF AN IMAGE OF THE SCREEN PROBES, in a compute pass of its own: the list of the rays the screen leaves emptied, then
 * the placement and what the pixels ask of the probes' rays. The answer is the run of the probes placed, which `encodeProbeTrace` takes. What follows the placement — the probe pool's marks of the cells the probes stand in,
 * in passes of its own — is encoded between the two.
 */
export function encodeProbePlacement(encoder: GPUCommandEncoder, run: ScreenProbeRun) {
  const cast = castOf(run)
  resetRayLists(encoder, run.resources)
  if (run.hitLit) resetProbeHitLighting(encoder, run.hitLit)
  const pass = beginPass(encoder, run)
  restoreSetAside(pass, run)
  placeProbes(pass, cast)
  pass.end()
  return cast
}

/** @internal The words the last image's young history's filter set aside, laid back over the history this image's temporal pass reads, for every
 *  closure, over the list of the last image's young tiles (emptied after, before this image's temporal passes fill it again). */
function restoreSetAside(pass: GPUComputePassEncoder, run: ScreenProbeRun) {
  const { youngCopy } = run.kernels
  const lists = [
    run.resources.young,
    ...(run.resources.closures?.sets ?? []).map((set) => set.young),
  ]
  const groups = [run.groups.restore, ...run.groups.closures.map((closure) => closure.restore)]
  lists.forEach((list, at) =>
    dispatchOver(pass, youngCopy.pipelines.youngCopy, groups[at]!, list, 0),
  )
}

/**
 * THE SECOND HALF OF AN IMAGE OF THE SCREEN PROBES, in a compute pass of its own: the choice of the rays, the trace, the filter, the short-range occlusion, the integration of the probes the pixels read (over the tiles it lists) and the temporal pass, which blends it. The reflection group — the depth
 * pyramid, the last lit image, the lighting's view — is group 1 of every kernel. The kernels over the probes are dispatched over the
 * atlas's rows that hold one (`probeArgs`), the scene's over the rays listed. The result is the history of this image's turn
 * (`ScreenProbeResources.history`), which the lighting reads, the young history's filtered words laid over it where the temporal pass set
 * them aside, the young tiles' lists emptied before the pass. `cast` is the run of the probes the placement answered.
 */
export function encodeProbeTrace(encoder: GPUCommandEncoder, run: ScreenProbeRun, cast: CastRun) {
  resetYoungTiles(encoder, run.resources)
  const pass = beginPass(encoder, run)
  chooseRays(pass, cast)
  traceAndFilter(pass, cast)
  addedStage(pass, run, cast)
  shadePixels(pass, run, cast)
  for (let closure = 1; closure < run.closures; closure++) shadePixels(pass, run, cast, closure)
  pass.end()
}
