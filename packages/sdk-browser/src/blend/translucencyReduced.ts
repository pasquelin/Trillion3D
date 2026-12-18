// THE SMALLER LAYERS OF THE TRANSLUCENCY (`translucency.ts`, `translucencyScale.ts`): what a set of targets smaller than
// the image holds beside them — the layers' depth, their texture feedback, the responsiveness marks, the place the
// composition at scale reads —, made with the set and given back with it.
import { DEPTH_FORMAT, FEEDBACK_FORMAT } from '../scene/targetFormats.ts'
import { attachmentTexture } from '../gpu/core/attachmentTexture.ts'

/** What a set of textures smaller than the image holds beside them (`TranslucencyTargets.reduced`). */
export interface ReducedLayers {
  /** True when this image's layers are drawn at a size other than the image's (`fitLayers`): only then do the passes of the smaller layers
   *  run (their depth, feedback, marks and the scaled-up composition). False where the share and the basis leave the layers the image's
   *  size. */
  apart: boolean
  /** The scene's depth at the textures' size, the layers' depth test (`translucencyDepth.ts`); the late set holds the first set's. */
  depthView: GPUTextureView
  /** The texture behind `depthView`, owned by the first set. */
  depthTexture?: GPUTexture
  /** Whether the depth is made this image (`layersReady`): the layers are not drawn before. Read on the first set's (`depthOwner`). */
  depthReady: boolean
  /** The late set's link to the first set's, which owns the depth and its state. */
  main?: ReducedLayers
  /** The texture feedback the layers write, at the textures' size and read by nothing: the layers write the request of the image's
   *  pixels, which the smaller target cannot hold. */
  feedbackTexture: GPUTexture
  feedbackView: GPUTextureView
  /** Whether a pass of this image's layers posted requests in `feedbackView`, which is then cleared no more (`layersFeedback`) and laid
   *  over the image's feedback target after the passes (`layReducedFeedback`). */
  feedbackPosted: boolean
  /** The marks of the responsiveness pass (`translucencyResponsive.ts`), made when it first draws. */
  responsive?: { texture: GPUTexture; view: GPUTextureView }
  /** What this set's composition at scale reads its place from (`translucencyCompose.ts`), made at the first composition. */
  upsample?: UpsampleState
}

/** The set that owns the depth of `reduced`: the first, which the late set links to. */
export const depthOwner = (reduced: ReducedLayers) => reduced.main ?? reduced

/** The words of the place the smaller layers `set` are composed from, their buffer, and the group that binds them with the depths of the
 *  layers and of the scene, made again when either depth changes. */
export interface UpsampleState {
  uniform: GPUBuffer
  floats: Float32Array<ArrayBuffer>
  group?: GPUBindGroup
  low?: GPUTextureView
  full?: GPUTextureView
}

/** What the smaller textures of a set `width × height` add: the texture feedback it writes and the depth — made by the first set, linked from the late one
 *  (`main`). */
export function createReduced(
  device: GPUDevice,
  [width, height]: readonly [number, number],
  main?: ReducedLayers,
): ReducedLayers {
  const feedback = attachmentTexture(
    device,
    'Trillion3D translucency feedback',
    FEEDBACK_FORMAT,
    width,
    height,
  )
  const own = {
    apart: false,
    depthReady: false,
    feedbackTexture: feedback.texture,
    feedbackView: feedback.view,
    feedbackPosted: false,
  }
  if (main) return { ...own, depthView: main.depthView, main }
  const depth = attachmentTexture(
    device,
    'Trillion3D translucency depth',
    DEPTH_FORMAT,
    width,
    height,
  )
  return { ...own, depthTexture: depth.texture, depthView: depth.view }
}

/** Gives back what `createReduced` made and the marks and the place's uniform made later. */
export function disposeReduced(reduced: ReducedLayers | undefined) {
  if (!reduced) return
  reduced.depthTexture?.destroy()
  reduced.feedbackTexture.destroy()
  reduced.responsive?.texture.destroy()
  reduced.upsample?.uniform.destroy()
}
