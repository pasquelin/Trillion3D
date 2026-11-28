import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { CanvasOnly, WebgpuGpuState } from '../backend/state/gpu.ts'
import { viewGpu, type WebgpuView } from '../backend/state/view.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'
import type { CanvasImage } from '../../gpu/core/canvasRecord.ts'
import { madeTextureBytes } from '../../gpu/core/textureBytes.ts'

/** What of a view's GPU share says which display holds its image and what composes it again
 *  (`freshDisplay`). */
type DisplayShare = Pick<
  WebgpuPagesRuntime['gpu'],
  'displayTexture' | 'composedDisplay' | 'canvasOnly' | 'displayView' | 'shownDisplay'
>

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
 * (`recompose`, `CanvasOnly`) — its lit image and surfaces, its finishing group, its composer, its
 * own copy of the view uniform, the image it read copied from the view's scratch
 * (`composingOnCanvas`) —: a view drawn since — placed on the canvas, a mirror's, a capture's — lit
 * the shared lighting with its own program, images and words, and a frame of the view dropped since
 * (`abandonFrameEncoder`) rewrote its scratch, its size words and the lighting's uniform through
 * the queue, none of which changes it. The copy of the uniform holds every word the canvas got —
 * the sizes, the scale the exposure showed it at, which the GPU measured on it or the CPU wrote for
 * it —: it is taken in the image's own commands, after the meter's copy, and no other image writes
 * it. The tone table is baked again first in the grade the view's image was drawn in
 * (`WebgpuView.toneDrawn`) where another view baked another since or a bake was dropped with its
 * frame (`ToneLut.encode`); a view that drew no grade yet has the last bake submitted put back
 * (`ToneLut.restore`). The finishing's uniform — its settings, the vignette, the image number the
 * dither and the grain follow — is as the last image encoded wrote it. No scene pass runs, so no
 * history, clock or frame number moves. Returns whether the display texture holds an image — a fact
 * of the display, what was last submitted into it (`displaySubmitted`), which a frame dropped
 * leaves as it was: targets just made hold none until an image composed for them is submitted — the
 * device granted them while the frames were held —, and are never presented, the canvas keeping the
 * image it shows, whose display is kept meanwhile (`keepShownDisplay`). `gpu`: the view's share
 * whose display is read, the drawn view's by default; the device and the lighting are the
 * session's. A frame holding its submit for its slot is sent first (`heldSent`): its image is the
 * one drawn last, and what it composes is its own work's.
 */
export function freshDisplay(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'views'>,
  gpu: DisplayShare = rt.gpu,
) {
  // Every reader hands the session's runtime or its core: the door reads its run and views.
  heldSent(rt as WebgpuPagesRuntime)
  const { run } = rt,
    { device, deferred } = rt.gpu
  const { canvasOnly: kept, displayView } = gpu
  if (!holdsImage(gpu)) return false
  if (!kept || !device || !deferred || !displayView || run.lost) return true
  const encoder = device.createCommandEncoder({ label: 'Trillion3D display colour' })
  recomposeGraded(deferred, encoder, displayView, kept, viewOfShare(rt, gpu)?.toneDrawn)
  device.queue.submit([encoder.finish()])
  gpu.canvasOnly = undefined
  return true
}

/** `kept` composed again into `view` — onto the canvas's texture `canvas` where it goes there — in
 *  the grade its view drew it in (`WebgpuView.toneDrawn`): the tone table baked again first where it
 *  holds another grade or a bake was dropped since (`ToneLut.encode`); for a view that drew no grade
 *  yet, the last bake submitted put back where one was dropped since (`ToneLut.restore`). Every
 *  image composed again: the display colour made fresh, the image put on the canvas again
 *  (`../loop/present.ts`), the owed image drawn aside (`../loop/owedAside.ts`). */
export function recomposeGraded(
  deferred: NonNullable<WebgpuGpuState['deferred']>,
  encoder: GPUCommandEncoder,
  view: GPUTextureView,
  kept: KeptComposition,
  grade: WebgpuView['toneDrawn'],
  canvas?: GPUTextureView,
) {
  if (grade) deferred.toneLut.encode(encoder, grade.values, grade.rank)
  else deferred.toneLut.restore()
  deferred.recompose(encoder, view, kept, canvas)
}

/** Whether the display holds the image last submitted into it, or what composes it again
 *  (`displaySubmitted`): read alone, nothing composed (`freshDisplay`). */
const holdsImage = (gpu: Pick<DisplayShare, 'displayTexture' | 'composedDisplay'>) =>
  !!gpu.displayTexture && gpu.composedDisplay === gpu.displayTexture

/** The view whose share of the GPU group `gpu` is: the drawn view's (`rt.gpu`), else the view aside
 *  that holds it (`viewGpu`) — the main view's where a view placed on its canvas reads its display
 *  (`mainCanvasImage`). */
function viewOfShare(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views'>, gpu: DisplayShare) {
  const { active, main, persistent } = rt.views
  if (gpu === rt.gpu) return active
  if (main.gpu === gpu) return main
  for (let at = 0; at < persistent.length; at++)
    if (persistent[at]!.gpu === gpu) return persistent[at]
  return undefined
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

/** The bytes of the drawn view's display that a release of its targets at the display's size leaves
 *  held (`keepShownDisplay`): the display holding the image the canvas shows, while a read under way
 *  defers its destroy (`dropShownDisplay`). None otherwise: a display that holds no image goes with
 *  the targets, and one kept with no read goes at once where the room is short (`makeTargets`). */
export const displayHeldByRead = ({ gpu, capture }: Pick<WebgpuPagesRuntime, 'gpu' | 'capture'>) =>
  capture.capturePending && holdsImage(gpu) ? madeTextureBytes(gpu.displayTexture!) : 0

/** The texture that holds the image the drawn view shows, for a reader to copy (`readbackImage`):
 *  the display, where an image composed for it was submitted (`freshDisplay`); else the display
 *  its targets had before, kept at the same size until one is (`keepShownDisplay`); none where none
 *  is kept — another display size, no image submitted yet. */
export const shownDisplay = (
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'views'>,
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
 * What the image being encoded keeps where it goes to the canvas alone (`fresh`, what the lighting's
 * `compose` or `keep` returned), written into the view's record the display's state does not name
 * (`ImageScratch.canvas`) — the display's state once that image is submitted (`displaySubmitted`):
 * its composer and the lit image, surfaces and copy of the view uniform it was bound to, its
 * background, and the views of the image it read copied into the record's own (`image`), which
 * `composed` names where one was composed from — none: the lit image itself. Never the view's
 * scratch (`images.composed`), which the view's next image rewrites as it is encoded: dropped after
 * its compose, it would leave the image submitted before it naming its own, another image composed
 * again. Two records a view, refilled in turn.
 */
export function composingOnCanvas(
  gpu: Pick<WebgpuGpuState, 'images' | 'canvasOnly'>,
  fresh: KeptComposition,
): CanvasOnly {
  const [first, second] = gpu.images.canvas,
    kept = gpu.canvasOnly === first ? second : first,
    { image } = kept,
    read = fresh.composed
  kept.clear = fresh.clear
  kept.asIs = fresh.asIs
  kept.upscales = fresh.upscales
  kept.sharpens = fresh.sharpens
  kept.composer = fresh.composer
  kept.hdr = fresh.hdr
  kept.surface = fresh.surface
  kept.own = fresh.own
  if (read) {
    image.color = read.color
    image.glow = read.glow
    image.finish = read.finish
    image.fringes = read.fringes
  }
  kept.composed = read && image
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
  if (display) gpu.displayImage = gpu.composingImage
  gpu.presenter?.submitted(display, gpu.displayImage)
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
  presenter.submitted(undefined, gpu.displayImage)
}
