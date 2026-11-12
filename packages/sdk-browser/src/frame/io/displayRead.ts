import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { CanvasOnly, WebgpuGpuState } from '../backend/state/gpu.ts'
import { viewGpu } from '../backend/state/view.ts'
import type { ComposeSource } from '../../lighting/deferred/deferred.ts'
import type { ComposedImage } from '../../lighting/deferred/program.ts'
import type { CanvasImage } from '../../gpu/core/canvasRecord.ts'
import { EXPOSURE_AT } from '../../post/exposure/frame.ts'

/** What of a view's GPU share says which display holds its image, and the exposure it was shown at
 *  (`freshDisplay`). */
type DisplayShare = Pick<
  WebgpuPagesRuntime['gpu'],
  'displayTexture' | 'composedDisplay' | 'canvasOnly' | 'displayView' | 'shownDisplay' | 'exposure'
>

/**
 * Makes the display texture the image last shown before a reader copies it or the canvas is given
 * it again. An image composed straight onto the canvas (`canvasOnly`) left it behind: it is
 * composed once more into the display texture alone — no scene pass runs, so no history, clock or
 * frame number moves —, from what the composition reads that a frame of the view dropped since
 * (`abandonFrameEncoder`) may have rewritten, put back as that image read it: the image and its size
 * words, from its record (`composingOnCanvas`); the tone table, baked again as the last bake
 * submitted left it where one was dropped with its frame since (`ToneLut.restore`) — another view's
 * grade where one drew between —; the scale the exposure showed it at, from the view's meter
 * (`ExposureMeter.reshow`) — the one the GPU measured on it, not the CPU's guess a frame encoded
 * after it wrote. The rest is as the last image encoded wrote it, through the queue: the words the
 * session's lighting keeps for every view — the display curve's rank, the raw output, the
 * sharpening, the alpha — and the finishing's uniform — its settings, the vignette, the image number
 * the dither and the grain follow. They are the view's own image's while no frame of it was dropped
 * since and no other view drew between its images (one placed on its canvas makes it write its
 * display, `placedOver`); a frame dropped leaves its own there, the same in a view whose settings
 * did not move but for the dither's and the grain's pattern, which follow the image's number.
 * Returns whether the display texture holds an image — a fact of the
 * display, what was last submitted into it (`displaySubmitted`), which a frame dropped leaves as it
 * was: targets just made hold none until an image composed for them is submitted — the device
 * granted them while the frames were held —, and are never presented, the canvas keeping the image
 * it shows, whose display is kept meanwhile (`keepShownDisplay`). `gpu`: the view's share whose
 * display is read, the drawn view's by default; the device and the lighting are the session's.
 */
export function freshDisplay(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>,
  gpu: DisplayShare = rt.gpu,
) {
  const { run } = rt,
    { device, deferred } = rt.gpu
  const { canvasOnly: kept, displayView } = gpu
  if (!gpu.displayTexture || gpu.composedDisplay !== gpu.displayTexture) return false
  if (!kept || !device || !deferred || !displayView || run.lost) return true
  deferred.toneLut.restore()
  const encoder = device.createCommandEncoder({ label: 'Trillion3D display colour' })
  gpu.exposure?.reshow(encoder, deferred.uniform, EXPOSURE_AT)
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
export const shownDisplay = (
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>,
  gpu: DisplayShare = rt.gpu,
) => (freshDisplay(rt, gpu) ? gpu.displayTexture : gpu.shownDisplay)

/** The image the main view's canvas shows, written into `into`: the display that holds it
 *  (`shownDisplay`), at its size, and the rectangle of the canvas the main view presents at where
 *  it has one (`world.viewport`), whichever view is drawn — what a view placed on that canvas puts
 *  back first where it takes the canvas's texture first in a task (`presenter.keepWith`). False
 *  where no display holds one. */
export function mainCanvasImage(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'views'>,
  into: CanvasImage,
) {
  const { main } = rt.views,
    share = viewGpu(rt, main),
    image = shownDisplay(rt, share)
  if (!image) return false
  into.image = image
  into.width = share.displaySize[0]
  into.height = share.displaySize[1]
  into.inRect = !!main.rect
  if (main.rect) Object.assign(into.rect, main.rect)
  return true
}

/**
 * What the image being encoded is composed from where it goes to the canvas alone, written into the
 * view's record the display's state does not name (`ImageScratch.canvas`) — the display's state once
 * that image is submitted (`displaySubmitted`): `composed`'s views, the lit image itself where
 * nothing was composed from it, and the size words of `source` copied. Never the view's scratch
 * (`images.composed`), the size words' arrays nor the lit image the lighting is bound to, which the
 * view's next image rewrites as it is encoded: dropped after its compose, it would leave the image
 * submitted before them naming its own, an older image or other words composed again. Two records
 * a view, refilled in turn: no image allocates one.
 */
export function composingOnCanvas(
  gpu: Pick<WebgpuGpuState, 'images' | 'canvasOnly' | 'hdrView'>,
  clear: GPUColor,
  composed: ComposedImage | undefined,
  asIs: boolean,
  source: ComposeSource,
): CanvasOnly {
  const [first, second] = gpu.images.canvas,
    kept = gpu.canvasOnly === first ? second : first,
    words = kept.source
  kept.clear = clear
  kept.asIs = asIs
  kept.composed.color = composed?.color ?? gpu.hdrView!
  kept.composed.finish = composed?.finish
  kept.composed.fringes = composed?.fringes
  const surface = source.surface ?? source.drawn
  for (let axis = 0; axis < 2; axis++) {
    words.drawn[axis] = source.drawn[axis]
    words.shown[axis] = source.shown[axis]
    words.surface[axis] = surface[axis]
  }
  return kept
}

/** Whether the main view is drawn and a view is placed at a rectangle of its canvas
 *  (`world.addView({ rect })`): that view's present draws over what the main view's took that frame
 *  and keeps nothing of it the frame after (`presentOn`), so the main view presents at each frame,
 *  held or drawn, and writes its display, which that view puts back in a task the main view takes
 *  no texture (`mainCanvasImage`): composed again inside that view's frame, it would read that
 *  view's words. */
export function placedOver({ active, main, persistent }: WebgpuPagesRuntime['views']) {
  if (active !== main) return false
  for (let at = 0; at < persistent.length; at++) if (!persistent[at]!.ownsCanvas) return true
  return false
}

/**
 * An image was submitted from the drawn view: one composed for its display (`composingDisplay`)
 * makes that the display's state — it holds the image, or, composed to the canvas alone, what to
 * compose it again from (`canvasOnly`) —, the one writer of that state, and the display kept for
 * the image before it (`keepShownDisplay`) goes. Any other image, and a frame dropped
 * (`abandonFrameEncoder`), leave the display as it was. So for the canvas, at the same submit:
 * what the image drew there is what it holds (`presenter.submitted`), the one writer of that too.
 */
export function displaySubmitted(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'capture'>) {
  const { gpu } = rt,
    display = gpu.composingDisplay
  gpu.presenter?.submitted(display)
  if (!display) return
  gpu.composedDisplay = display
  gpu.canvasOnly = gpu.composingCanvas
  gpu.composingDisplay = gpu.composingCanvas = undefined
  dropShownDisplay(rt)
}

/**
 * A frame dropped after it took its canvas's texture (`presenter.dropped`) left it unwritten, which
 * the page would show blank at the end of the task — a taken texture nothing drew into is presented
 * as transparent black —: the image the canvas showed, the display that holds it (`shownDisplay`),
 * is presented into it now, in a command buffer of its own, as a held frame presents it. None where
 * no display holds an image (a first image at a new size: there is none to show yet).
 */
export function keepCanvasImage(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'views'>) {
  const { gpu, run } = rt,
    { presenter, device } = gpu
  if (!presenter?.dropped() || !device || run.lost) return
  const image = shownDisplay(rt)
  if (!image) return
  const { active, main } = rt.views,
    [width, height] = gpu.displaySize,
    owns = active === main || active.ownsCanvas
  const encoder = device.createCommandEncoder({ label: 'Trillion3D kept canvas image' })
  if (!presenter.present(encoder, image, width!, height!, active.rect, owns, active.frame)) return
  device.queue.submit([encoder.finish()])
  presenter.submitted()
}
