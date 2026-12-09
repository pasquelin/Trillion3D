// The render pass descriptors' colour and depth targets every pass builds on: a colour attachment
// cleared or loaded, its view given or set at each draw, an empty pass that clears a view, a pass
// of one colour target, a depth-only pass.

/** Transparent black: the clear a colour attachment takes when none is given, one value for all. */
const TRANSPARENT: GPUColor = [0, 0, 0, 0]

/** The colour attachment of `view` cleared to `clearValue` and stored. */
export const clearedView = (
  view: GPUTextureView,
  clearValue: GPUColor = TRANSPARENT,
): GPURenderPassColorAttachment => ({ view, loadOp: 'clear', storeOp: 'store', clearValue })

/** A colour attachment cleared to `clearValue`, its view set at each draw. */
export const clearedAttachment = (clearValue?: GPUColor) =>
  clearedView(undefined as unknown as GPUTextureView, clearValue)

/** The colour attachment of `view` loaded and stored: what a pass draws is laid over it. */
export const loadedView = (view: GPUTextureView): GPURenderPassColorAttachment => ({
  view,
  loadOp: 'load',
  storeOp: 'store',
})

/** A colour attachment loaded and stored, its view set at each draw. */
export const loadedAttachment = () => loadedView(undefined as unknown as GPUTextureView)

/** `view` cleared to `clearValue` by an empty render pass named `label`. */
export function clearView(
  encoder: GPUCommandEncoder,
  label: string,
  view: GPUTextureView,
  clearValue?: GPUColor,
) {
  encoder.beginRenderPass({ label, colorAttachments: [clearedView(view, clearValue)] }).end()
}

/** A pass named `label` over the one colour attachment `target`. */
function oneTargetPass(label: string, target: GPURenderPassColorAttachment) {
  const descriptor = {
    label,
    colorAttachments: [target] as (GPURenderPassColorAttachment | null | undefined)[],
  } satisfies GPURenderPassDescriptor
  return { target, descriptor }
}

/** A pass's colour target named `label`, cleared to `clearValue` (else to zero) before the first
 *  draw — a fullscreen pass's writes every pixel of it; its view is set at each draw. */
export const clearedColourTarget = (label: string, clearValue?: GPUColor) =>
  oneTargetPass(label, clearedAttachment(clearValue))

/** A pass's colour target named `label`, loaded and stored: what it draws is laid over the
 *  image; its view is set at each draw. */
export const loadedColourTarget = (label: string) => oneTargetPass(label, loadedAttachment())

/** A depth-only render pass named `label`: no colour target, its depth view set at each draw,
 *  cleared to `clearValue` where one is given, else loaded, and stored. */
export function depthOnlyPass(label: string, clearValue?: number) {
  const depthStencilAttachment: GPURenderPassDepthStencilAttachment =
    clearValue === undefined
      ? { view: undefined as never, depthLoadOp: 'load', depthStoreOp: 'store' }
      : {
          view: undefined as never,
          depthClearValue: clearValue,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        }
  return { label, colorAttachments: [], depthStencilAttachment } satisfies GPURenderPassDescriptor
}
