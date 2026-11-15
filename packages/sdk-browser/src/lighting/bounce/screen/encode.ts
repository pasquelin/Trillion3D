import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { SCREEN_PROBE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { RadianceCache } from '../cache/radianceCache.ts'
import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { REFLECTION_GROUP } from '../../reflections/viewLayout.ts'
import type { ScreenProbeGroups } from './groups.ts'
import type { CastKernels, ScreenProbeKernels } from './kernels.ts'
import type { ScreenProbeResources } from './resources.ts'
import type { ScreenProbeGeometry } from './screenProbeLayout.ts'
import { CLASSIFIED_POINTS } from './integratePassWgsl.ts'
import { LEVEL_TEXEL, SPREAD_LEVEL } from './probeFilterWgsl.ts'
import { CLEAR_MOVER_LIGHT } from './moverRaysWgsl.ts'
import { MOVER_LIGHT_WORDS } from './moversWgsl.ts'
import {
  INTEGRATE_TILE_SIDE,
  PIXEL_TILE_SIDE,
  SCREEN_PROBE_ARGS,
  adaptiveWorkgroups,
  gatherMipSide,
  integrateArgsAt,
} from './screenProbeLayout.ts'
import type { MeshStageRun } from './meshStage.ts'
import type { ClosureTiles } from '../../../visibility/closureTiles/closureTiles.ts'
import { closureArgsAt } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import { TRACE_MESH_GROUP, TRACE_MESH_LIST } from './traceMeshWgsl.ts'
import type { TracedSceneGroups } from './traceGroups.ts'
import { resetProbeHitLighting } from './hitLitStage.ts'
import type { LitListRun } from '../../reflections/hitLighting/listPasses.ts'
import type { ProbeLitKernels } from './hitLitKernels.ts'
import { encodeLitList } from '../../reflections/hitLighting/listPasses.ts'
import { TRACE_TRACED_SCENE } from './traceTracedWgsl.ts'
import { encodeMoverList, type MoverListRun } from '../../movers/moverList.ts'
import type { OcclusionTrianglesStage } from './occlusionTriangles.ts'
import { OCCLUSION_TRIANGLES_SCENE } from './occlusionTrianglesWgsl.ts'

/** What a frame's dispatches are made of. */
export interface ScreenProbeRun {
  kernels: ScreenProbeKernels
  resources: ScreenProbeResources
  groups: ScreenProbeGroups
  /** The reflection group: the depth pyramid, the last lit image and the lighting's view. */
  reflection: GPUBindGroup
  /** The part of it the scene stages read: the view, the lighting's view and the sky light (`reflectionSceneLayout`). */
  sceneReflection: GPUBindGroup
  settings: ScreenProbeSettings
  /** The closures the image shades: those the record holds, held to the most any surface of the scene has (`mostClosures`); below two, the passes of the closures past the first (the occlusion, the integration, the temporal blend) are not run. */
  closures: number
  /** The radiance cache, whose update the probes' importance is added to before: none where the cache is none. */
  cache?: Pick<RadianceCache, 'encode' | 'clearLobes'>
  /** The scene stage that casts the rays through the scene's triangles, where this image has it (`tracedSceneOf`): none, the rays are marched. */
  traced?: TracedSceneGroups
  /** The hit lighting of the probes' rays, where the stage above marks their hits to light where they stand (`probeHitLitOf`): dispatched after it. */
  hitLit?: LitListRun<ProbeLitKernels>
  /** The short-range occlusion cast through the scene's triangles, where this image has it (`occlusionTrianglesStageOf`): it takes the place of the occlusion's pass of the horizon search. */
  occlusionTriangles?: OcclusionTrianglesStage
  /** The tiles that hold the closures past the first (`closureTilesOf`), where the view holds several: the classified integration of those closures runs over them. */
  closureTiles?: ClosureTiles
  /** The meshes' fields stage (`meshStageOf`), where this image traces them for the probes the scene stage marches through the global field: dispatched before it. */
  meshes?: MeshStageRun
  /** A stage a pass of the frame adds once the rays are traced and filtered (`ScreenProbeStage`), where its kernel is compiled: dispatched over the scene stage's group 0. */
  stage?: { pipeline: GPUComputePipeline; encode(pass: GPUComputePassEncoder): void }
  /** The mover's level is measured this image (`moverLevelMeasured`, `SP_FLAG_MOVER_LEVEL`): its passes are dispatched, none else. */
  moverLevel: boolean
  /** The movers' listing of the image (`../../movers/moverList.ts`), where a pose moved: encoded before the scene stage that reads it, unless a
   *  reader before the probes encoded it this image. */
  movers?: MoverListRun
}

/** What the passes over the probes are made of: the run, its kernels and groups over the probes. */
export type CastRun = Omit<ScreenProbeRun, 'kernels' | 'groups'> & {
  kernels: CastKernels
  groups: ScreenProbeGroups['cast']
}

/** The bytes at which the arguments of the kernels over the probes in use and over their texels start. */
const PROBES_AT = SCREEN_PROBE_ARGS.probes * 4
const TEXELS_AT = SCREEN_PROBE_ARGS.texels * 4

/** A dispatch of a kernel `pipeline` over `group` in group 0, `x` by `y` workgroups. */
function dispatch(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  x: number,
  y: number,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(Math.max(1, x), Math.max(1, y))
}

/** A dispatch over `group` of the workgroups `args` holds at byte `at`, written by the GPU (`probeArgs`) or a list's head. */
function dispatchOver(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  args: GPUBuffer,
  at: number,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroupsIndirect(args, at)
}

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

/** The scene's stage over the list of the rays the screen left, after the movers' listing where a pose moved (`../../movers/moverList.ts`, every
 *  path's): the march through the global distance field, the radiance cache answering the rays it leaves; or, where the image casts them through
 *  the scene's triangles (`run.traced`), that trace — group 2 the scene trace, the rays traced through the movers' clusters past their reach — and
 *  then the radiance cache's answer to the rays it left (`traceFar`, over the march's group). The scene stages read the part of the reflection group
 *  that is theirs (`run.sceneReflection`), set before them and the whole group set back after, for the kernels that follow. */
function traceScene(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources, traced, meshes } = run
  const { sceneRays } = resources
  // The movers' list, whatever path the rays take: the traced stage, the movers' rays and the level read it.
  if (run.movers) encodeMoverList(pass, run.movers)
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

/** What the probes' rays found on the movers' clusters, at an image the mover's level is measured: the faces' sums of the last image cleared,
 *  then a group a probe (`moverRaysWgsl.ts`). */
function moverRays(pass: GPUComputePassEncoder, run: CastRun) {
  const { pipelines } = run.kernels.moverRays
  dispatch(
    pass,
    pipelines[CLEAR_MOVER_LIGHT],
    run.groups.moverRays,
    ceilDiv(MOVER_LIGHT_WORDS, 64),
    1,
  )
  dispatchOver(pass, pipelines.moverRays, run.groups.moverRays, run.resources.args, PROBES_AT)
}

/** The mover's level, at an image it is measured, once the temporal filter of the probes wrote their texels: what the movers' boxes cover of
 *  each texel of the probes that measure, then each uniform probe's level spread over the probes round it (`moverLevelWgsl.ts`). */
function measureLevel(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, resources } = run
  const { tilesX, tilesY } = resources.geometry
  const { pipelines } = kernels.probeFilter
  dispatchOver(pass, pipelines[LEVEL_TEXEL], groups.probeFilter, resources.args, TEXELS_AT)
  dispatch(
    pass,
    pipelines[SPREAD_LEVEL],
    groups.probeFilter,
    ceilDiv(tilesX, 8),
    ceilDiv(tilesY, 8),
  )
}

/** The trace of the rays — the screen's stage, which lists the rays it left, the scene's over that list: the near trace, then the radiance
 *  cache for the share of a ray it leaves —, then, where the mover's level is measured, what the rays found on the movers' clusters
 *  (`moverRays`), then the filter: the composite into the octahedron, the temporal filter of the probes, the spatial passes, the
 *  conversion to what the pixels read and the levels of the filtered radiance. */
function traceAndFilter(pass: GPUComputePassEncoder, run: CastRun) {
  const { groups, kernels, settings, resources } = run
  const { args } = resources
  dispatchOver(pass, kernels.traceScreen.pipelines.traceScreen, groups.traceScreen, args, PROBES_AT)
  traceScene(pass, run)
  if (run.moverLevel) moverRays(pass, run)
  dispatchOver(pass, kernels.composite.pipelines.composite, groups.composite, args, PROBES_AT)
  dispatchOver(pass, kernels.probeFilter.pipelines.probeFilter, groups.probeFilter, args, TEXELS_AT)
  if (run.moverLevel) measureLevel(pass, run)
  for (let k = 0; k < settings.spatialFilterPasses; k++)
    dispatchOver(pass, kernels.spatial.pipelines.spatialFilter, groups.spatial[k], args, TEXELS_AT)
  dispatchOver(pass, kernels.convert.pipelines.convert, groups.convert, args, PROBES_AT)
  gatherLevels(pass, run)
}

/** The integration of the probes the pixels read: where the tiles are classified, the tiles of cells (pixels, or one in each two by two block where the integration is downsampled) classified
 *  by the most complete mode their pixels need (a tile with no lit pixel cleared), then the integration of the tiles of each mode, dispatched over the workgroups the classification counted;
 *  else one integration over every cell. For the closure `closure` past the first the tiles classified are its overflow tiles, the dispatch of the classification the closure tiles' own;
 *  where its region is not there, none. */
function integratePixels(
  pass: GPUComputePassEncoder,
  run: ScreenProbeRun,
  cast: CastRun,
  { tile, integrate }: PixelGroups,
  closure = 0,
) {
  const { geometry: g, tileArgs } = run.resources
  if (!integrate) return
  const { integrateEvery } = cast.kernels
  const classify = closure ? cast.kernels.tileOverflow : cast.kernels.tile
  const modes = closure ? cast.kernels.integrateOverflow : cast.kernels.integrate
  const reduction = run.settings.integrateDownsample
  const cells = [
    ceilDiv(ceilDiv(g.width, reduction), INTEGRATE_TILE_SIDE),
    ceilDiv(ceilDiv(g.height, reduction), INTEGRATE_TILE_SIDE),
  ] as const
  if (classify && modes) {
    // A closure past the first whose overflow region is not bound yet (`regionBinding`) integrates none this image.
    if (!tile || (closure && !run.closureTiles)) return
    dispatch(pass, classify.pipelines.tileInit, tile, 1, 1)
    if (closure) {
      dispatchOver(
        pass,
        classify.pipelines.tileClassify,
        tile,
        run.closureTiles!.args,
        closureArgsAt(closure),
      )
    } else dispatch(pass, classify.pipelines.tileClassify, tile, ...cells)
    dispatch(pass, classify.pipelines.tileFinish, tile, 1, 1)
    CLASSIFIED_POINTS.forEach((point, mode) =>
      dispatchOver(pass, modes.pipelines[point], integrate, tileArgs, integrateArgsAt(mode)),
    )
  } else if (integrateEvery) {
    dispatch(pass, integrateEvery.pipelines.integrateEvery, integrate, ...cells)
  }
}

/** The short-range occlusion's pass over an image of the geometry `g`, a thread a texel of the image over `downsample`. */
function dispatchOcclusion(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  g: Pick<ScreenProbeGeometry, 'width' | 'height'>,
  downsample: number,
) {
  dispatch(
    pass,
    pipeline,
    group,
    ceilDiv(ceilDiv(g.width, downsample), 8),
    ceilDiv(ceilDiv(g.height, downsample), 8),
  )
}

/** The short-range occlusion alone, in a compute pass of its own with the reflection group `reflection` set: the irradiance field's (`encodeFieldOcclusion`). */
export function encodeOcclusionOnly(
  encoder: GPUCommandEncoder,
  reflection: GPUBindGroup,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  g: Pick<ScreenProbeGeometry, 'width' | 'height'>,
  downsample: number,
) {
  const pass = encoder.beginComputePass({ label: SCREEN_PROBE_PASS })
  pass.setBindGroup(REFLECTION_GROUP, reflection)
  dispatchOcclusion(pass, pipeline, group, g, downsample)
  pass.end()
}

/** The groups of a closure's pixels: the first closure's are the run's own, those of each closure past it are `ScreenProbeGroups.closures`' (the same kernels over the closure's textures). */
type PixelGroups = Pick<ScreenProbeGroups, 'occlusion' | 'temporal' | 'young' | 'scatter'> &
  Pick<ScreenProbeGroups, 'tile' | 'stochastic' | 'integrate'>

/** The list of the young tiles of the closure `closure` (0 the first): its own where it is past the first. */
const youngTilesOf = (resources: ScreenProbeResources, closure: number) =>
  closure ? resources.closures!.sets[closure - 1]!.young : resources.young

/** @internal The lists of the young tiles of every closure, each emptied by a copy of the head `listHead` holds, before the temporal passes append to them. */
export function resetYoungTiles(
  encoder: Pick<GPUCommandEncoder, 'copyBufferToBuffer'>,
  resources: Pick<ScreenProbeResources, 'listHead' | 'young' | 'closures'>,
) {
  for (const list of [resources.young, ...(resources.closures?.sets ?? []).map((set) => set.young)])
    encoder.copyBufferToBuffer(resources.listHead, 0, list, 0, 16)
}

/** The short-range occlusion of the pixels of the closure `closure`: the first closure's over the view, the pass through the scene's triangles where this image has it, else the horizon search; the closures
 *  past the first over their overflow tiles (`closureTilesOf`), the pass through the triangles where its overflow pass is compiled, else the horizon search's;
 *  where the closure's region of the closure tiles is not there yet, none. */
function searchOcclusion(
  pass: GPUComputePassEncoder,
  run: ScreenProbeRun,
  cast: CastRun,
  groups: PixelGroups,
  closure: number,
) {
  const { geometry: g } = run.resources
  const { kernels, settings } = run
  const stage = run.occlusionTriangles
  if (!closure) {
    if (stage) {
      pass.setBindGroup(OCCLUSION_TRIANGLES_SCENE.group, stage.groups[1])
      dispatchOcclusion(pass, stage.pipeline, stage.groups[0], g, settings.occlusionDownsample)
    } else if (settings.occlusion)
      dispatchOcclusion(
        pass,
        kernels.occlusion.pipelines.occlusion,
        groups.occlusion!,
        g,
        settings.occlusionDownsample,
      )
    return
  }
  const { closureTiles } = run
  if (!closureTiles) return
  const triangles = stage?.overflow?.closures[closure - 1]
  if (stage?.overflow && triangles) {
    pass.setBindGroup(OCCLUSION_TRIANGLES_SCENE.group, triangles[1])
    dispatchOver(
      pass,
      stage.overflow.pipeline,
      triangles[0],
      closureTiles.args,
      closureArgsAt(closure),
    )
  } else if (settings.occlusion && groups.occlusion && cast.kernels.occlusionOverflow)
    dispatchOver(
      pass,
      cast.kernels.occlusionOverflow.pipelines.occlusion,
      groups.occlusion,
      closureTiles.args,
      closureArgsAt(closure),
    )
}

/** The pixels of the closure `closure` (0 the first): the short-range occlusion is searched, the probes they read integrated, the texel each reads of that integration picked where it is downsampled, the temporal pass blends
 *  the light with its history, writing what the lighting reads, and the young history's filter writes over it where the history is young, over the tiles the temporal pass listed.
 *  A closure past the first is the overflow pixels: its occlusion (`searchOcclusion`) and its classified integration (`integratePixels`) run over
 *  the overflow tiles of the closure tiles, and only the pixels that hold the closure are lit (`SurfaceBuffer.closureNormals` is cleared where they hold none). The
 *  texel picks, the temporal pass and the young history's filter are over the view for every closure (the view's dispatch, with a layer of the
 *  words for each closure), as the integration where the tiles are not classified; a pixel that holds no closure is not lit and its layer is cleared. */
function shadePixels(pass: GPUComputePassEncoder, run: ScreenProbeRun, cast: CastRun, closure = 0) {
  const { geometry: g } = run.resources
  const { kernels } = run
  const groups: PixelGroups = closure ? run.groups.closures[closure - 1]! : run.groups
  const image = [ceilDiv(g.width, PIXEL_TILE_SIDE), ceilDiv(g.height, PIXEL_TILE_SIDE)] as const
  searchOcclusion(pass, run, cast, groups, closure)
  integratePixels(pass, run, cast, groups, closure)
  if (cast.kernels.stochastic && groups.stochastic)
    dispatch(pass, cast.kernels.stochastic.pipelines.stochasticOffsets, groups.stochastic, ...image)
  dispatch(pass, kernels.temporal.pipelines.temporal, groups.temporal, ...image)
  // The young history's filter, then its words over the history the lighting reads, both over the tiles the temporal pass listed.
  const young = youngTilesOf(run.resources, closure)
  dispatchOver(pass, kernels.young.pipelines.youngFilter, groups.young, young, 0)
  dispatchOver(pass, kernels.youngCopy.pipelines.youngCopy, groups.scatter, young, 0)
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
