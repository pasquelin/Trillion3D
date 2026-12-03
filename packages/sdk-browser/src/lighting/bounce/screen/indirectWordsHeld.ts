// The words of each view's indirect light, held per view: written by indirectWords.ts, read by the lighting.
import type { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'

/** The words of a view, at the size of its image, and the image they were last written in. */
export interface IndirectWordsHeld {
  device: GPUDevice
  texture: GPUTexture
  view: GPUTextureView
  params: GPUBuffer
  size: readonly [number, number]
  frame: number
  group: GPUBindGroup | undefined
  identity: ReturnType<typeof createWebgpuBindIdentity>
}
/** The view's words given back with it, each retired with its bytes (this image's commands may still name them). */
export const heldIndirectWords = viewState<IndirectWordsHeld>((state) => {
  retire(state.device, state.texture)
  retire(state.device, state.params)
})

/** The words this image's writer wrote, none where it wrote none this image. */
export function indirectWordsView(rt: WebgpuPagesRuntime) {
  const state = heldIndirectWords.get(rt.gpu)
  return state && state.frame === rt.run.frame ? state.view : undefined
}
