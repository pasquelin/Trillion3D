// THE GROUPS OF THE WATER'S PASSES ON THE SCENE THEY READ (`WaterSceneGroups`): made on the views of its colour
// and its depth, and kept for the two colour targets the images are lit in by turns. The water family's code.
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import {
  WATER_COPY_BINDINGS as C,
  WATER_MASK_BINDINGS as M,
  WATER_TILE_BINDINGS as T,
} from '../waterLayout.ts'
import {
  behindWater,
  holdDepthCopy,
  waterShadeGroup,
  type WaterSceneGroups,
  type WaterTargets,
} from '../waterTargets.ts'
import { waterScenePipelines } from './waterSceneStages.ts'

const buffer = (binding: number, held: GPUBuffer) => ({ binding, resource: { buffer: held } })

/** A group of the scene copies' layout: `color` and `depth` read, drawn over the list `tiles`. */
const copyGroup = (
  device: GPUDevice,
  targets: WaterTargets,
  color: GPUTextureView,
  depth: GPUTextureView,
  tiles: GPUBuffer,
) =>
  device.createBindGroup({
    layout: waterScenePipelines(device).color.layout,
    entries: [
      buffer(C.params, targets.params),
      { binding: C.color, resource: color },
      { binding: C.depth, resource: depth },
      { binding: C.sampler, resource: postSamplers(device).clamped },
      buffer(C.tiles, tiles),
    ],
  })

/** The group of the tiles' kernels, reading the depths `water` and `opaque`. */
const kernelGroup = (
  device: GPUDevice,
  targets: WaterTargets,
  water: GPUTextureView,
  opaque: GPUTextureView,
) =>
  device.createBindGroup({
    layout: waterScenePipelines(device).kernelLayout,
    entries: [
      buffer(T.params, targets.params),
      { binding: T.waterDepth, resource: water },
      { binding: T.opaqueDepth, resource: opaque },
      buffer(T.mask, targets.tileMask),
      buffer(T.list, targets.tileList),
      buffer(T.args, targets.tileArgs),
      buffer(T.dispatch, targets.tileDispatch),
      buffer(T.grown, targets.tileGrown),
      buffer(T.draws, targets.tileDraws),
    ],
  })

const holds = (
  held: WaterSceneGroups | undefined,
  hdr: GPUTextureView,
  depth: GPUTextureView,
  tiled: boolean,
) => held?.hdr === hdr && held.depth === depth && held.tiled === tiled

/** The groups on the scene lit in `hdr` over `depth`, read where it was lit (`tiled`) or by its copy: those held for it, else made. */
export function waterSceneGroups(
  device: GPUDevice,
  targets: WaterTargets,
  hdr: GPUTextureView,
  depth: GPUTextureView,
  tiled: boolean,
): WaterSceneGroups {
  holdDepthCopy(device, targets, tiled)
  const { scene: last, sceneBefore: before, views } = targets
  if (last && holds(last, hdr, depth, tiled)) return last
  targets.sceneBefore = last
  if (before && holds(before, hdr, depth, tiled)) return (targets.scene = before)
  const read = { hdr, depth, tiled }
  return (targets.scene = {
    ...read,
    shade: waterShadeGroup(device, targets, read),
    copy: copyGroup(device, targets, hdr, depth, targets.tileList),
    under: copyGroup(device, targets, hdr, depth, targets.tileGrown),
    over: copyGroup(device, targets, views.sceneColor, views.waterDepth, targets.tileList),
    mask: device.createBindGroup({
      layout: waterScenePipelines(device).mask.layout,
      entries: [
        buffer(M.params, targets.params),
        { binding: M.waterDepth, resource: views.waterDepth },
        { binding: M.opaqueDepth, resource: depth },
        { binding: M.sceneLinear, resource: behindWater(targets, read).depth },
        buffer(M.tiles, targets.tileList),
      ],
    }),
    kernels: kernelGroup(device, targets, views.waterDepth, depth),
    // Without the depth pass the water is in the scene's depth once shaded and the depth copy held back is
    // the scene without it: the same kernels read the two swapped.
    shaded: kernelGroup(device, targets, depth, views.waterDepth),
  })
}
