import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What sends a frame holding its submit before the display colour is read
 *  (`../loop/slot.ts` `releaseHeld`), which registers it as it loads (`readsAfterHeld`): no frame
 *  holds before that module runs. */
let heldSent: (rt: WebgpuPagesRuntime) => void = () => {}

/** `send` runs before every read of the display colour (`freshDisplay`). */
export function readsAfterHeld(send: (rt: WebgpuPagesRuntime) => void) {
  heldSent = send
}

/**
 * Makes the display texture the image last shown before a reader copies it or the canvas is given
 * it again. An image composed straight onto the canvas (`canvasOnly`) left it behind: it is
 * composed once more into the display texture alone from what it kept, the view's own
 * (`recompose`) — its lit image and surfaces, its finishing group, its composer, its own copy of
 * the view uniform —, the tone table baked again first in the grade the view's image was drawn in
 * (`WebgpuView.toneDrawn`) where another view baked another since: a view drawn since — placed on
 * the canvas, a mirror's, a capture's — lit the shared lighting with its own program, images and
 * words, which change nothing of it. No scene pass runs, so no history, clock or frame number moves
 * and the pixels are those the canvas got. Returns whether the display texture holds an image:
 * targets just made hold none until a frame composes for them (`composedDisplay`) — the device
 * granted them while the frames were held —, and are never presented, the canvas keeping the image
 * it shows. A frame holding its submit for its slot is sent first (`heldSent`): its image is the one
 * drawn last, and what it composes is its own work's.
 */
export function freshDisplay(rt: WebgpuPagesRuntime) {
  heldSent(rt)
  const { gpu, run } = rt
  const { canvasOnly: kept, device, deferred, displayView } = gpu
  if (!gpu.displayTexture || gpu.composedDisplay !== gpu.displayTexture) return false
  if (!kept || !device || !deferred || !displayView || run.lost) return true
  const encoder = device.createCommandEncoder({ label: 'Trillion3D display colour' })
  const grade = rt.views.active.toneDrawn
  // Baked only where the table holds another grade (`ToneLut.encode`).
  if (grade) deferred.toneLut.encode(encoder, grade.values, grade.rank)
  deferred.recompose(encoder, displayView, kept)
  device.queue.submit([encoder.finish()])
  gpu.canvasOnly = undefined
  return true
}
