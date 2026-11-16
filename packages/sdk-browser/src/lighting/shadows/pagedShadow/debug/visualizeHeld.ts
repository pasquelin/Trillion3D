// What the shadow maps' view of what the projection drew holds on a runtime (`visualizeView.ts`, the
// screen pass): its pipeline, uniform, copy of the image and text overlay, and their release — what
// the view calls once it is left and the session's close calls (`frame/io/metrics.ts`), whatever the
// view draws. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import type { createTextOverlay } from '../../../../diagnostic/see/textOverlay.ts'
import type { screenPassPipeline } from '../../../../diagnostic/see/screenPass.ts'

/** What a runtime keeps of the screen pass: its pipeline, uniform, copy of the image and the copy's
 *  view, its bind group with the pipeline and views it was made over (made again where one moved),
 *  and its text overlay. */
export interface ViewState {
  pipeline: ReturnType<typeof screenPassPipeline>
  params: GPUBuffer
  copy?: GPUTexture
  copyView?: GPUTextureView
  bound?: {
    readonly pipeline: GPURenderPipeline
    readonly copy: GPUTextureView
    readonly shown: GPUTextureView
    readonly group: GPUBindGroup
  }
  overlay: ReturnType<typeof createTextOverlay>
}
export const visualizeViewStates = new WeakMap<object, ViewState>()

/** Gives the screen pass's resources back, its uniform and its copy of the image retired with the
 *  image that may still name them: the view is left while an image is encoded. */
export function disposePagedShadowVisualizeView(rt: Pick<WebgpuPagesRuntime, 'gpu'>) {
  const state = visualizeViewStates.get(rt)
  if (!state) return
  retireOrDestroy(rt.gpu.device, state.params)
  retireOrDestroy(rt.gpu.device, state.copy)
  state.overlay.dispose(rt.gpu.device)
  visualizeViewStates.delete(rt)
}
