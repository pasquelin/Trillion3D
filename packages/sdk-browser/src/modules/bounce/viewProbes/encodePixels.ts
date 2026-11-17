import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import type { ViewProbeGroups } from './groups.ts'
import type { ViewProbeResources } from './resources.ts'
import { CLASSIFIED_POINTS } from './integratePassWgsl.ts'
import {
  INTEGRATE_TILE_SIDE,
  PIXEL_TILE_SIDE,
  integrateArgsAt,
  type ViewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { closureArgsAt } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import { OCCLUSION_TRIANGLES_SCENE } from './occlusionTrianglesWgsl.ts'
import { type CastRun, type ViewProbeRun, PASS, dispatch, dispatchOver } from './encodeRun.ts'

/** The integration of the probes the pixels read: where the tiles are classified, the tiles of cells (pixels, or one in each two by two block where the integration is downsampled) classified
 *  by the most complete mode their pixels need (a tile with no lit pixel cleared), then the integration of the tiles of each mode, dispatched over the workgroups the classification counted;
 *  else one integration over every cell. For the closure `closure` past the first the tiles classified are its overflow tiles, the dispatch of the classification the closure tiles' own;
 *  where its region is not there, none. */
function integratePixels(
  pass: GPUComputePassEncoder,
  run: ViewProbeRun,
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
  const cellsX = ceilDiv(ceilDiv(g.width, reduction), INTEGRATE_TILE_SIDE),
    cellsY = ceilDiv(ceilDiv(g.height, reduction), INTEGRATE_TILE_SIDE)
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
    } else dispatch(pass, classify.pipelines.tileClassify, tile, cellsX, cellsY)
    dispatch(pass, classify.pipelines.tileFinish, tile, 1, 1)
    for (let mode = 0; mode < CLASSIFIED_POINTS.length; mode++)
      dispatchOver(
        pass,
        modes.pipelines[CLASSIFIED_POINTS[mode]!],
        integrate,
        tileArgs,
        integrateArgsAt(mode),
      )
  } else if (integrateEvery) {
    dispatch(pass, integrateEvery.pipelines.integrateEvery, integrate, cellsX, cellsY)
  }
}

/** The near occlusion's pass over an image of the geometry `g`, a thread a texel of the image over `downsample`. */
function dispatchOcclusion(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  g: Pick<ViewProbeGeometry, 'width' | 'height'>,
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

/** The near occlusion alone, in a compute pass of its own with the reflection group `reflection` set: the diffuse grid's (`encodeFieldOcclusion`). */
export function encodeOcclusionOnly(
  encoder: GPUCommandEncoder,
  reflection: GPUBindGroup,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  g: Pick<ViewProbeGeometry, 'width' | 'height'>,
  downsample: number,
) {
  const pass = encoder.beginComputePass(PASS)
  pass.setBindGroup(REFLECTION_GROUP, reflection)
  dispatchOcclusion(pass, pipeline, group, g, downsample)
  pass.end()
}

/** The groups of a closure's pixels: the first closure's are the run's own, those of each closure past it are `ViewProbeGroups.closures`' (the same kernels over the closure's textures). */
type PixelGroups = Pick<ViewProbeGroups, 'occlusion' | 'temporal' | 'young' | 'scatter'> &
  Pick<ViewProbeGroups, 'tile' | 'stochastic' | 'integrate'>

/** The list of the young tiles of the closure `closure` (0 the first): its own where it is past the first. */
const youngTilesOf = (resources: ViewProbeResources, closure: number) =>
  closure ? resources.closures!.sets[closure - 1]!.young : resources.young

/** The lists of the young tiles of every closure, each emptied by a copy of the head `listHead` holds, before the temporal passes append to them. */
export function resetYoungTiles(
  encoder: Pick<GPUCommandEncoder, 'copyBufferToBuffer'>,
  resources: Pick<ViewProbeResources, 'listHead' | 'young' | 'closures'>,
) {
  encoder.copyBufferToBuffer(resources.listHead, 0, resources.young, 0, 16)
  const sets = resources.closures?.sets
  if (sets)
    for (let at = 0; at < sets.length; at++)
      encoder.copyBufferToBuffer(resources.listHead, 0, sets[at]!.young, 0, 16)
}

/** The near occlusion of the pixels of the closure `closure`: the first closure's over the view, the pass through the scene's triangles where this image has it, else the horizon search; the closures
 *  past the first over their overflow tiles (`closureTilesOf`), the pass through the triangles where its overflow pass is compiled, else the horizon search's;
 *  where the closure's region of the closure tiles is not there yet, none. */
function searchOcclusion(
  pass: GPUComputePassEncoder,
  run: ViewProbeRun,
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

/** The pixels of the closure `closure` (0 the first): the near occlusion is searched, the probes they read integrated, the texel each reads of that integration picked where it is downsampled, the temporal pass blends
 *  the light with its history, writing what the lighting reads, and the young history's filter writes over it where the history is young, over the tiles the temporal pass listed.
 *  A closure past the first is the overflow pixels: its occlusion (`searchOcclusion`) and its classified integration (`integratePixels`) run over
 *  the overflow tiles of the closure tiles, and only the pixels that hold the closure are lit (`SurfaceBuffer.closureNormals` is cleared where they hold none). The
 *  texel picks, the temporal pass and the young history's filter are over the view for every closure (the view's dispatch, with a layer of the
 *  words for each closure), as the integration where the tiles are not classified; a pixel that holds no closure is not lit and its layer is cleared. */
export function shadePixels(
  pass: GPUComputePassEncoder,
  run: ViewProbeRun,
  cast: CastRun,
  closure = 0,
) {
  const { geometry: g } = run.resources
  const { kernels } = run
  const groups: PixelGroups = closure ? run.groups.closures[closure - 1]! : run.groups
  const imageX = ceilDiv(g.width, PIXEL_TILE_SIDE),
    imageY = ceilDiv(g.height, PIXEL_TILE_SIDE)
  searchOcclusion(pass, run, cast, groups, closure)
  integratePixels(pass, run, cast, groups, closure)
  if (cast.kernels.stochastic && groups.stochastic)
    dispatch(
      pass,
      cast.kernels.stochastic.pipelines.stochasticOffsets,
      groups.stochastic,
      imageX,
      imageY,
    )
  dispatch(pass, kernels.temporal.pipelines.temporal, groups.temporal, imageX, imageY)
  // The young history's filter, then its words over the history the lighting reads, both over the tiles the temporal pass listed.
  const young = youngTilesOf(run.resources, closure)
  dispatchOver(pass, kernels.young.pipelines.youngFilter, groups.young, young, 0)
  dispatchOver(pass, kernels.youngCopy.pipelines.youngCopy, groups.scatter, young, 0)
}
