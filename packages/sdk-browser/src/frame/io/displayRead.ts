import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * Makes the display texture the image last shown before a reader copies it or the canvas is given
 * it again. An image composed straight onto the canvas (`canvasOnly`) left it behind: it is
 * composed once more from the same lit image, finishing group and uniforms, by the composer it was
 * composed with — a view drawn since, a mirror's or a capture's, lit the lighting with a program
 * of its own or with none, whose composition may not finish the image —, into the display texture
 * alone — no scene pass runs, so no history, clock or frame number moves and the pixels
 * are those the canvas got. Returns whether the display texture holds an image: targets just made
 * hold none until a frame composes for them (`composedDisplay`) — the device granted them while
 * the frames were held —, and are never presented, the canvas keeping the image it shows.
 */
export function freshDisplay(rt: WebgpuPagesRuntime) {
  const { gpu, run } = rt
  const { canvasOnly: kept, device, deferred, displayView } = gpu
  if (!gpu.displayTexture || gpu.composedDisplay !== gpu.displayTexture) return false
  if (!kept || !device || !deferred || !displayView || run.lost) return true
  const encoder = device.createCommandEncoder({ label: 'Trillion3D display colour' })
  deferred.compose(
    encoder,
    displayView,
    kept.clear,
    undefined,
    kept.composed,
    kept.asIs,
    kept.source,
    true,
    kept.composer,
  )
  device.queue.submit([encoder.finish()])
  gpu.canvasOnly = undefined
  return true
}
