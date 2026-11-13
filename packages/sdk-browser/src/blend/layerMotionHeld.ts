import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { viewKey } from '../frame/backend/state/viewKey.ts'
import { LAYER_MOTION_FORMAT } from './responsive.ts'

/** What a view holds of its layers' motion (`layerMotion.ts`): its uniform — the view's head and the
 *  items' steps — with the steps as last written (`packed`) and the group naming it, the world each
 *  item was drawn at, and the image those worlds are. */
export interface LayerMotion {
  readonly device: GPUDevice
  readonly view: GPUBuffer
  readonly packed: Float32Array
  readonly group: GPUBindGroup
  /** The world each item stood at in the last image that drew the pass. */
  readonly drawnWorld: WeakMap<object, Float64Array>
  /** The image (`run.frame`) whose worlds `drawnWorld` holds: the last that drew the pass, or a still
   *  one after it. */
  worldsAt: number
}

/** Each view's layers' motion, by the view's own key (`viewKey`): the runtime's GPU group is traded
 *  from view to view, never the state of one. */
export const heldLayerMotion = new WeakMap<object, LayerMotion>()

/** The layers' motion target, one of the frame's targets (`TargetSet`): made with them where their
 *  plan counted it (`programsMoved`, `frameTargetAllocation`, `buildTargets`), given back with them
 *  (`releaseSet`), traded with them — a set made beside those in place holds its own —, never made
 *  nor given back within a frame. */
export interface LayerMotionTarget {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
  /** The image (`run.frame`) whose pass drew every layer's motion into it. */
  drawnAt: number
}

/** The layers' motion target of `width`×`height` (`LAYER_MOTION_FORMAT`). */
export function createLayerMotionTarget(
  device: GPUDevice,
  width: number,
  height: number,
): LayerMotionTarget {
  const texture = device.createTexture({
    label: 'Trillion3D layers motion',
    size: { width, height },
    format: LAYER_MOTION_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  return { texture, view: texture.createView(), drawnAt: -1 }
}

/** The render size, per view (`viewKey`), at which the budget refused a plan of the frame's targets
 *  that counted the layers' motion target (`dropLayerMotion`). */
const droppedAt = new WeakMap<object, { width: number; height: number }>()

/** Whether the plan of the frame's targets at the render size `width`×`height` (the targets' own by
 *  default) counts the layers' motion target (`frameTargetAllocation`), and so whether the set made
 *  of it holds one (`buildTargets`, `targetsHold`): the temporal pass runs over layers whose programs
 *  draw a motion — none that sorts its layers per pixel —, and the budget did not refuse a plan
 *  holding it at that size. Funded with them before the pools, as the responsiveness target is. */
export function programsMoved(
  rt: WebgpuPagesRuntime,
  width = rt.gpu.allocatedSize[0],
  height = rt.gpu.allocatedSize[1],
) {
  if (rt.blendState.blendGpu.length === 0 || !taaWanted(rt.gpu) || rt.vis.blendPipelines?.oit)
    return false
  const dropped = droppedAt.get(viewKey(rt.gpu))
  return !dropped || dropped.width !== width || dropped.height !== height
}

/** Takes the layers' motion target out of the plan of the frame's targets at the render size
 *  `width`×`height`, where the budget refused a plan that counted it: true where it did — the size is
 *  asked again without it, and the images drawn there follow no layer's motion, the scene's vector
 *  alone (`TaaView.layers` 0) —, false where the plan held none, the refusal then the plan's own. A
 *  plan of another size counts it again. */
export function dropLayerMotion(rt: WebgpuPagesRuntime, width: number, height: number) {
  if (!programsMoved(rt, width, height)) return false
  droppedAt.set(viewKey(rt.gpu), { width, height })
  return true
}

/** Says the pass drew every layer's motion this image: no pipeline it asked was missing. */
export function markLayerMotionDrawn(rt: WebgpuPagesRuntime) {
  const target = rt.gpu.layerMotion
  if (target) target.drawnAt = rt.run.frame
}

/** The layers' motion target the temporal pass binds: the set's, whether this image's pass drew it or
 *  not — the uniform says when it is followed (`layerMotionThisImage`) —, so the groups that name it
 *  stay as they were from one image to the next; none where the set holds none. */
export const layerMotionTarget = (rt: WebgpuPagesRuntime) => rt.gpu.layerMotion?.view

/** The layers' motion this image's pass drew whole, which the temporal pass follows; none else. */
export function layerMotionThisImage(rt: WebgpuPagesRuntime) {
  const target = rt.gpu.layerMotion
  return target?.drawnAt === rt.run.frame ? target.view : undefined
}

/** Gives the set's target back with the frame's targets (`releaseSet`): its bytes are theirs, counted
 *  again from none. */
export function disposeLayerMotion(gpu: { layerMotion?: LayerMotionTarget }) {
  gpu.layerMotion?.texture.destroy()
  gpu.layerMotion = undefined
}
