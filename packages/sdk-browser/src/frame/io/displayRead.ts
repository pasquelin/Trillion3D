import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * Makes the display texture the image last shown before a reader copies it or the canvas is given
 * it again. An image composed straight onto the canvas (`canvasOnly`) left it behind: it is
 * composed once more from the same lit image, finishing group and uniforms, into the display
 * texture alone — no scene pass runs, so no history, clock or frame number moves and the pixels
 * are those the canvas got. Returns whether the display texture holds an image: targets just made
 * hold none until a frame composes for them (`composedDisplay`) — the device granted them while
 * the frames were held —, and are never presented, the canvas keeping the image it shows, whose
 * display is kept meanwhile (`keepShownDisplay`).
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
 * holds the image the canvas shows is kept, read in the place of theirs, which hold none until a
 * frame composes into them (`shownDisplay`): the one in place where a frame composed into it
 * (`freshDisplay`, composed now where the image went to the canvas alone), taken out of the targets
 * the release destroys; the one kept before where it holds none — targets made again twice at one
 * image. At another display size none is kept: no image of the size asked is held.
 */
export function keepShownDisplay(rt: WebgpuPagesRuntime, sameSize: boolean) {
  const { gpu } = rt
  if (sameSize && !freshDisplay(rt)) return
  gpu.shownDisplay?.destroy()
  gpu.shownDisplay = sameSize ? gpu.displayTexture : undefined
  if (!sameSize) return
  if (gpu.colorTexture === gpu.displayTexture) gpu.colorTexture = undefined
  gpu.displayTexture = undefined
}

/** The texture that holds the image the drawn view shows, for a reader to copy (`readbackImage`):
 *  the display, where a frame composed into it (`freshDisplay`); else the display its targets had
 *  before, kept at the same size until one does (`keepShownDisplay`); none where none is kept —
 *  another display size, no image composed yet. */
export const shownDisplay = (rt: WebgpuPagesRuntime) =>
  freshDisplay(rt) ? rt.gpu.displayTexture : rt.gpu.shownDisplay

/** A frame was submitted from the drawn view: one that composed into the display in place lets the
 *  display kept for the image before it go (`keepShownDisplay`). */
export function letShownDisplayGo(
  gpu: Pick<WebgpuPagesRuntime['gpu'], 'shownDisplay' | 'composedDisplay' | 'displayTexture'>,
) {
  if (!gpu.shownDisplay || !gpu.displayTexture || gpu.composedDisplay !== gpu.displayTexture) return
  gpu.shownDisplay.destroy()
  gpu.shownDisplay = undefined
}
