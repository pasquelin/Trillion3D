import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { viewKey } from '../frame/backend/state/viewKey.ts'
import { viewState } from '../frame/backend/state/viewState.ts'
import { retire } from '../gpu/core/frameRetire.ts'
import { refusalNow } from '../gpu/core/refusal.ts'
import { oncePerSharedDevice } from '../gpu/core/deviceTenure.ts'
import { standInTexture } from '../gpu/core/standIns.ts'
import { ledgerRoom } from '../gpu/core/deviceLedger.ts'
import { LAYER_MOTION_FORMAT } from './responsive.ts'
import { LAYER_MOTION_BYTES } from './layerMotionWgsl.ts'

/** What a view holds of its layers' motion (`layerMotion.ts`): its uniform, the view's alone, and the
 *  group naming it with the cut's poses now and before it was made over (`worlds`, `previous`). */
export interface LayerMotion {
  readonly device: GPUDevice
  readonly view: GPUBuffer
  group: GPUBindGroup | undefined
  worlds: GPUTextureView | undefined
  previous: GPUTextureView | undefined
}

/** Each view's layers' motion, by the view's own key (`viewState`): the runtime's GPU group is traded
 *  from view to view, never the state of one. Given back with the view (`disposeViewStates`), the
 *  session's close among them: its uniform retired, as an image being encoded may still name it. */
export const heldLayerMotion = viewState<LayerMotion>((held) => retire(held.device, held.view))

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

/** The render sizes, per view (`viewKey`), whose plan of the frame's targets the budget refused for the
 *  layers' motion target's bytes, each with the time (`refusalNow`) the plan counts it again at
 *  (`dropLayerMotion`). */
const drops = new WeakMap<object, Map<number, number>>()

/** One render size as a key of `drops`. */
const sizeKey = (width: number, height: number) => width * 65536 + height

/** Whether the plan of the frame's targets at the render size `width`×`height` (the targets' own by
 *  default) counts the layers' motion target (`frameTargetAllocation`), and so whether the set made
 *  of it holds one (`buildTargets`, `targetsFit`): the temporal pass runs over layers whose programs
 *  draw a motion — none that sorts its layers per pixel —, and the budget's refusal of a plan
 *  holding it at that size, if any, waited its time out. Funded with them before the pools, as the
 *  responsiveness target is. */
export function programsMoved(
  rt: WebgpuPagesRuntime,
  width = rt.gpu.allocatedSize[0],
  height = rt.gpu.allocatedSize[1],
) {
  if (rt.blendState.blendGpu.length === 0 || !taaWanted(rt.gpu) || rt.vis.blendPipelines?.oit)
    return false
  const until = drops.get(viewKey(rt.gpu))?.get(sizeKey(width, height))
  return until === undefined || refusalNow() >= until
}

/** Whether the budget's refusal of the frame's targets `asked` (`budget`: a refusal of the budget's,
 *  not the device's own, which tells no deficit) is the layers' motion target's to cover: their plan
 *  counted it, and the room the budget holds (`ledgerRoom`) takes the plan without it. A deficit
 *  larger than the target is the plan's own, which the scale steps down or waits for. */
export function motionCoversRefusal(
  rt: WebgpuPagesRuntime,
  asked: { renderWidth: number; renderHeight: number; requestedBytes: number },
  budget: boolean,
) {
  const { renderWidth: width, renderHeight: height } = asked
  return (
    budget &&
    programsMoved(rt, width, height) &&
    asked.requestedBytes - width * height * LAYER_MOTION_BYTES <= ledgerRoom(rt.gpu.device)
  )
}

/** Takes the layers' motion target out of the plan of the frame's targets at the render size
 *  `width`×`height`, whose refusal it covers (`motionCoversRefusal`), until `until` (`refusalNow`, the
 *  wait the scale's memory refusals double, `ScaleControl.memoryRefused`): the size is asked again
 *  without it, the images drawn there follow no layer's motion, the scene's vector alone
 *  (`TaaView.layers` 0); once the wait is out the plan counts it again (`targetsFit`), so room the
 *  budget gained brings it back. Each size holds its own: a plan of another size counts it. */
export function dropLayerMotion(
  rt: WebgpuPagesRuntime,
  width: number,
  height: number,
  until: number,
) {
  const key = viewKey(rt.gpu)
  let sizes = drops.get(key)
  if (!sizes) drops.set(key, (sizes = new Map()))
  sizes.set(sizeKey(width, height), until)
}

/** Says the pass drew every layer's motion this image: no pipeline it asked was missing. */
export function markLayerMotionDrawn(rt: WebgpuPagesRuntime) {
  const target = rt.gpu.layerMotion
  if (target) target.drawnAt = rt.run.frame
}

/** The layers' motion target the temporal pass and the reflections' accumulation bind: the set's,
 *  whether this image's pass drew it or not — the uniform says when it is followed
 *  (`layerMotionThisImage`, `layersOwnMotion`) —, so the groups that name it stay as they were from one
 *  image to the next; none where the set holds none. */
export const layerMotionTarget = (rt: WebgpuPagesRuntime) => rt.gpu.layerMotion?.view

/** The layers' motion this image's pass drew whole, which the temporal pass follows; none else. */
export function layerMotionThisImage(rt: WebgpuPagesRuntime) {
  const target = rt.gpu.layerMotion
  return target?.drawnAt === rt.run.frame ? target.view : undefined
}

/** A texel of `LAYER_MOTION_FORMAT`, once in the device's tenure (`oncePerSharedDevice`): what the reflections' accumulation
 *  binds where the view's set holds no target (`layerMotionTarget`), which no invocation reads, the view never telling it
 *  drawn (`layersOwnMotion`). A stand-in every session binds alike and none writes: no session's close gives it back, the
 *  tenure's end does. */
export const noLayerMotion = oncePerSharedDevice((device: GPUDevice) =>
  standInTexture(device, 'Trillion3D no layers motion', LAYER_MOTION_FORMAT).createView(),
)

/**
 * Whether the layers' motion the set's target holds is, at each pixel of this image, the motion of its own that the layer
 * covering the pixel drew: drawn whole (`drawnAt`) by the view's image before this one, the one its history keeps
 * (`TaaFrameState.seen`), its camera — without jitter, to the bit — the one of the image before it and of this one
 * (`TaaFrameState.stood`, two images, as the velocity stage counts this one), this image drawn on its grid (`previousRender`).
 * The pass drew each layer's motion over the camera's (`layerMotionOf`): the camera standing, a layer that stands drew none
 * and lies at the same pixels now, one that moves drew its own. What the reflections' front surface, which has no vector, is
 * told still by pixel by pixel (`frontStillAt`), where a see-through surface moves somewhere in the image (`layerMovers`).
 * Under a camera that moves, the motion drawn holds the camera's of the image before, which no view keeps: none.
 */
export function layersOwnMotion({ gpu }: WebgpuPagesRuntime) {
  const state = gpu.velocity?.measured ? gpu.velocity.frame : undefined
  const [width, height] = gpu.targetSize
  return (
    !!state &&
    gpu.layerMotion?.drawnAt === state.seen &&
    state.stood >= 2 &&
    state.previousRender[0] === width &&
    state.previousRender[1] === height
  )
}

/** Gives the set's target back with the frame's targets (`releaseSet`): its bytes are theirs, counted
 *  again from none. */
export function disposeLayerMotion(gpu: { layerMotion?: LayerMotionTarget }) {
  gpu.layerMotion?.texture.destroy()
  gpu.layerMotion = undefined
}
