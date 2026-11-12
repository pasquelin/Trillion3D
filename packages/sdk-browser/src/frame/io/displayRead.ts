import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * Makes the display texture the image last shown before a reader copies it or the canvas is given
 * it again. An image composed straight onto the canvas (`canvasOnly`) left it behind: it is
 * composed once more from the same lit image, finishing group and uniforms, into the display
 * texture alone — no scene pass runs, so no history, clock or frame number moves and the pixels
 * are those the canvas got. Returns whether the display texture holds an image — a fact of the
 * display, what was last submitted into it (`displaySubmitted`), which a frame dropped leaves as it
 * was: targets just made hold none until an image composed for them is submitted — the device
 * granted them while the frames were held —, and are never presented, the canvas keeping the image
 * it shows, whose display is kept meanwhile (`keepShownDisplay`).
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
  )
  device.queue.submit([encoder.finish()])
  gpu.canvasOnly = undefined
  return true
}

/**
 * The drawn view's targets go for others, at the display's size where `sameSize`: the display that
 * holds the image the canvas shows is kept, read in the place of theirs, which hold none until an
 * image composed for them is submitted (`shownDisplay`): the one in place where it holds the image
 * (`freshDisplay`, composed now where the image went to the canvas alone), taken out of the targets
 * the release destroys; the one kept before where it holds none — targets made again twice at one
 * image. At another display size none is kept: no image of the size asked is held.
 */
export function keepShownDisplay(rt: WebgpuPagesRuntime, sameSize: boolean) {
  const { gpu } = rt
  if (sameSize && !freshDisplay(rt)) return
  dropShownDisplay(rt)
  if (!sameSize) return
  gpu.shownDisplay = gpu.displayTexture
  if (gpu.colorTexture === gpu.displayTexture) gpu.colorTexture = undefined
  gpu.displayTexture = undefined
}

/** The display kept for the image the canvas shows let go (`keepShownDisplay`) — destroyed once a
 *  read under way is done (`capturePending`): the copy it waits to encode never names a destroyed
 *  texture. */
export function dropShownDisplay({ gpu, capture }: Pick<WebgpuPagesRuntime, 'gpu' | 'capture'>) {
  const kept = gpu.shownDisplay,
    reading = capture.capturePending
  gpu.shownDisplay = undefined
  if (!kept) return
  if (!reading) return kept.destroy()
  const destroy = () => kept.destroy()
  void reading.then(destroy, destroy)
}

/** The texture that holds the image the drawn view shows, for a reader to copy (`readbackImage`):
 *  the display, where an image composed for it was submitted (`freshDisplay`); else the display
 *  its targets had before, kept at the same size until one is (`keepShownDisplay`); none where none
 *  is kept — another display size, no image submitted yet. */
export const shownDisplay = (rt: WebgpuPagesRuntime) =>
  freshDisplay(rt) ? rt.gpu.displayTexture : rt.gpu.shownDisplay

/**
 * An image was submitted from the drawn view: one composed for its display (`composingDisplay`)
 * makes that the display's state — it holds the image, or, composed to the canvas alone, what to
 * compose it again from (`canvasOnly`) —, the one writer of that state, and the display kept for
 * the image before it (`keepShownDisplay`) goes. Any other image, and a frame dropped
 * (`abandonFrameEncoder`), leave the display as it was.
 */
export function displaySubmitted(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'capture'>) {
  const { gpu } = rt,
    display = gpu.composingDisplay
  if (!display) return
  gpu.composedDisplay = display
  gpu.canvasOnly = gpu.composingCanvas
  gpu.composingDisplay = gpu.composingCanvas = undefined
  dropShownDisplay(rt)
}
