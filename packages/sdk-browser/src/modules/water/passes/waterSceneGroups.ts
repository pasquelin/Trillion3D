// THE GROUPS OF THE WATER'S PASSES ON THE SCENE THEY READ (`WaterSceneGroups`): made on the views of its colour
// and its depth, and kept for the two colour targets the images are lit in by turns. The water family's code.
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { idleTooLong } from '../../../gpu/core/idleKeep.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { waterDepthCopy } from '../waterTargetResources.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import {
  WATER_COPY_BINDINGS as C,
  WATER_MASK_BINDINGS as M,
  WATER_TILE_BINDINGS as T,
} from '../waterLayout.ts'
import {
  behindWater,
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

/** Has `targets` hold the copy of the scene's depth from the first image that copies the scene (not `tiled`), and give it back, with the
 *  groups that name it, once none did for `IDLE_KEEP_IMAGES` images: a camera that goes in and out of the water's crest makes nothing
 *  again. `frame` is the image. The groups of the way the images leave are set aside (`sceneAside`), and found there when they come back. */
function holdDepthCopy(device: GPUDevice, targets: WaterTargets, tiled: boolean, frame: number) {
  const { scene, sceneBefore, sceneAside } = targets
  if (scene && scene.tiled !== tiled) {
    targets.scene = sceneAside?.scene
    targets.sceneBefore = sceneAside?.sceneBefore
    targets.sceneAside = { scene, sceneBefore }
  }
  if (!tiled) targets.copiedAt = frame
  const held = targets.sceneDepth
  if (tiled ? !held || !idleTooLong(frame, targets.copiedAt) : held) return
  if (held) {
    retire(device, held)
    targets.sceneAside = undefined
  }
  const { width, height, factor } = targets
  targets.sceneDepth = tiled ? undefined : waterDepthCopy(device, width, height, factor)
  targets.views.sceneDepth = targets.sceneDepth?.createView()
}

/** The copy of the scene's depth of a session whose image draws no water, given back after the same pause (`holdDepthCopy`), with every
 *  group on the scene: no frame of water opens to do it. The water's other targets stay, as its next image finds them. */
export function settleDepthCopy(rt: WebgpuPagesRuntime) {
  const targets = rt.blendState.waterTargets
  if (!targets?.sceneDepth || !idleTooLong(rt.run.frame, targets.copiedAt)) return
  retire(rt.gpu.device!, targets.sceneDepth)
  targets.scene = targets.sceneBefore = targets.sceneAside = undefined
  targets.sceneDepth = targets.views.sceneDepth = undefined
}

/** The groups on the scene lit in `hdr` over `depth`, read where it was lit (`tiled`) or by its copy: those held for it, else made. `frame` is the image. */
export function waterSceneGroups(
  device: GPUDevice,
  targets: WaterTargets,
  hdr: GPUTextureView,
  depth: GPUTextureView,
  tiled: boolean,
  frame: number,
): WaterSceneGroups {
  holdDepthCopy(device, targets, tiled, frame)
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
