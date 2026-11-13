import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { LAYER_MOTION_BYTES } from './layerMotionWgsl.ts'

/** What a view holds of its layers' motion (`layerMotion.ts`): its view and items' buffers and group,
 *  its target, the world each item was drawn at, and the image whose pass drew it whole. */
export interface LayerMotion {
  readonly device: GPUDevice
  readonly view: GPUBuffer
  table: GPUBuffer | undefined
  packed: Float32Array
  group: GPUBindGroup | undefined
  texture: GPUTexture | undefined
  targetView: GPUTextureView | undefined
  width: number
  height: number
  /** The world each item stood at in the last image that drew the pass. */
  readonly drawnWorld: WeakMap<object, Float64Array>
  /** The image (`run.frame`) whose worlds `drawnWorld` holds: the last that drew the pass, or a still
   *  one after it. */
  worldsAt: number
  /** The image (`run.frame`) whose pass drew every layer's motion. */
  drawnAt: number
}

/** Each view's (`rt.gpu`) layers' motion. */
export const heldLayerMotion = new WeakMap<object, LayerMotion>()

/** Whether the frame's targets count the layers' motion target (`frameTargetAllocation`): the temporal
 *  pass runs over layers whose programs draw a motion — none that sorts its layers per pixel. Funded
 *  with them before the pools, as the responsiveness target is. */
export const programsMoved = (rt: WebgpuPagesRuntime) =>
  rt.blendState.blendGpu.length > 0 && taaWanted(rt.gpu) && !rt.vis.blendPipelines?.oit

/** The target given back and its bytes taken out of the frame's targets. */
export function releaseLayerMotionTarget(rt: WebgpuPagesRuntime, made: LayerMotion) {
  if (!made.texture) return
  made.texture.destroy()
  rt.gpu.targetBytes -= made.width * made.height * LAYER_MOTION_BYTES
  made.texture = made.targetView = undefined
  made.width = made.height = 0
}

/** Says the pass drew every layer's motion this image: no pipeline it asked was missing. */
export function markLayerMotionDrawn(rt: WebgpuPagesRuntime) {
  const made = heldLayerMotion.get(rt.gpu)
  if (made) made.drawnAt = rt.run.frame
}

/** The layers' motion target the temporal pass binds: the view's, once made, whether this image's pass
 *  drew it or not — the uniform says when it is followed (`layerMotionThisImage`) —, so the groups that
 *  name it stay as they were from one image to the next; none before it is made or once given back. */
export const layerMotionTarget = (rt: WebgpuPagesRuntime) =>
  heldLayerMotion.get(rt.gpu)?.targetView

/** The layers' motion this image's pass drew whole, which the temporal pass follows; none else. */
export function layerMotionThisImage(rt: WebgpuPagesRuntime) {
  const made = heldLayerMotion.get(rt.gpu)
  return made?.drawnAt === rt.run.frame ? made.targetView : undefined
}

/** Frees the target where no layer is drawn, the temporal pass is off or the layers are drawn smaller
 *  (`apart`, which draws no motion): it lives only while a page has layers at the image's size composed
 *  before it. Asked by the draw the temporal pass reads, whether that pass runs or not, and by the
 *  temporal pass for an image with no layer. */
export function retireLayerMotion(rt: WebgpuPagesRuntime, apart = false) {
  const made = heldLayerMotion.get(rt.gpu)
  if (made && (apart || !taaWanted(rt.gpu) || rt.blendState.blendGpu.length === 0))
    releaseLayerMotionTarget(rt, made)
}

/** Frees the target with the frame's targets, whose bytes are then counted again from none
 *  (`targetsSet.ts`); the table and the view stay with the view's state. */
export function disposeLayerMotion(gpu: object) {
  const made = heldLayerMotion.get(gpu)
  if (!made?.texture) return
  made.texture.destroy()
  made.texture = made.targetView = undefined
  made.width = made.height = 0
}
