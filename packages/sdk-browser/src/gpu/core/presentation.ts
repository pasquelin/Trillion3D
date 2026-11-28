import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { sharedGpuDevice } from './sessionHandle.ts'
import { createPresent, type PresentRect } from './presentAt.ts'
import { canvasImageKept, canvasImageReplaced, closeCanvasImage } from './canvasHandover.ts'
import { CANVAS_FORMAT } from './canvasFormat.ts'
import { drawingShown, drawingSize, drawingWithdrawn, presentDrawingSize } from './drawingSize.ts'
import { canvasImage, canvasRecord, type CanvasImage } from './canvasRecord.ts'

/** Configures `context` on `device` itself — WebGPU refuses a session's handle, no `GPUDevice` —,
 *  one presenter more presenting on `canvas` (`presenting`): configuring blanks the canvas, so the
 *  image of a closed session stays until this one draws. */
function configureCanvas(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  format: GPUTextureFormat,
) {
  canvasImageReplaced(canvas)
  context.configure({
    device: sharedGpuDevice(device),
    format,
    alphaMode: 'opaque',
    colorSpace: 'srgb',
  })
  countPresenting(canvas, 1)
}

/** How many presenters configured each canvas and are still open (`canvasHold`): the canvas is
 *  withdrawn when the last of them leaves. One leaving while another still presents on the canvas —
 *  a view disposed after another added on its canvas opened, or before it — leaves the context
 *  configured: every presenter configures a canvas alike, for the page's device, so one
 *  configuration serves the others, which unconfigured would see every frame refused. */
const presenting = new WeakMap<HTMLCanvasElement, number>()

/** One presenter more configured `canvas`, or one left it, `by` +1 or −1: whether none is left. */
function countPresenting(canvas: HTMLCanvasElement, by: 1 | -1) {
  const open = (presenting.get(canvas) ?? 0) + by
  presenting.set(canvas, open)
  return open === 0
}

/** What a presenter knows of its canvas: whether it is configured — at once, or at the first
 *  present for a canvas that keeps a closed session's image —, the image the canvas holds
 *  (`canvasRecord`, each image put there told with `numbering`) — nothing once anything else may
 *  have reached it —, and the canvas texture that image was last drawn into: a view is placed on it
 *  alone. */
function canvasHold(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  format: GPUTextureFormat,
  numbering: object | undefined,
) {
  let configured = false,
    shown: GPUTexture | undefined,
    keeper: CanvasKeeper | undefined
  const record = canvasRecord(canvas, numbering),
    kept = canvasImage()
  const configure = () => {
    if (configured) return
    configureCanvas(device, canvas, context, format)
    configured = true
  }
  if (!canvasImageKept(canvas)) configure()
  return joined(record, {
    get configured() {
      return configured
    },
    /** The presenter leaves the canvas, once: whether it was the last open one that configured it,
     *  the canvas then its to withdraw. */
    leave() {
      if (!configured) return false
      configured = false
      return countPresenting(canvas, -1)
    },
    get shown() {
      return shown
    },
    /** The whole canvas's texture this frame, blank until a composition fills it (`composed`) and
     *  is submitted. */
    targetView(width: number, height: number) {
      configure()
      presentDrawingSize(canvas, width, height)
      // The canvas shows this presenter's images from now on: said once, at its first.
      if (!shown) drawingShown(canvas)
      shown = context.getCurrentTexture()
      record.taken(shown)
      return shown.createView()
    },
    /** What gives back the image the canvas's own view shows (`keepWith`), into `kept`. */
    get keeper() {
      return keeper
    },
    kept,
    keepWith: (keep: CanvasKeeper) => void (keeper = keep),
    /** `texture`, taken by a view placed on the canvas, is the canvas's this task (`taken`). */
    adopt(texture: GPUTexture) {
      shown = texture
      record.taken(texture)
    },
    /** Nothing shown any more. */
    release() {
      shown = undefined
      record.cleared()
    },
  })
}

/** What writes the image the canvas's own view shows into `into` — the display that holds it, at
 *  its size, and the rectangle of the canvas that view presents at —: false where none holds one.
 *  `into` is the presenter's record, made once: no ask allocates an answer. */
type CanvasKeeper = (into: CanvasImage) => boolean

/** Unconfigures `context`, once no session follows on a kept canvas (`closeCanvasImage`). */
function withdraw(canvas: HTMLCanvasElement, context: GPUCanvasContext) {
  closeCanvasImage(canvas, () => {
    context.unconfigure()
    // Unconfiguring replaces the drawing buffer with transparent black, but a reader that copies
    // the canvas (`drawImage`, `copyExternalImageToTexture`) still sees the last image in
    // Chromium: resetting the bitmap the HTML way — a size write — makes the withdrawal hold for
    // every reader.
    const { width } = canvas
    canvas.width = width
    // Blank: a size asked from now on is taken at once (`askDrawingSize`).
    drawingWithdrawn(canvas)
  })
}

/** Source is already display encoded. No second tone map or color conversion. A canvas that keeps
 *  its image across sessions (`canvasHandover.ts`) is configured at the first present only.
 *
 *  The canvas keeps the image last presented into it: WebGPU replaces its drawing buffer only when
 *  a new texture is taken (`getCurrentTexture`), when it is configured or when it is sized. So the
 *  presenter knows which display image, at which size and where, the canvas holds (`holds`), and a
 *  held frame that would copy that same image again encodes nothing. Each image it puts there is
 *  told, with `numbering` — the clock of images of its world (`ImageClock`) —, to what follows the
 *  canvas (`followCanvasImages`): a reader of it tells its world's images from another's. */
export function createGpuPresenter(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  numbering?: object,
) {
  const context = canvas.getContext('webgpu')
  if (!context) throw new Error('WEBGPU_CANVAS_UNAVAILABLE')
  const format = CANVAS_FORMAT
  const hold = canvasHold(device, canvas, context, format, numbering)
  try {
    return presenterOf(device, canvas, context, format, hold)
  } catch (error) {
    if (hold.leave()) context.unconfigure()
    throw error
  }
}

/** The image the canvas's own view shows (`keepWith`) drawn into `texture` as that view presents
 *  it — whole, or at its rectangle of `canvas` the rest cleared (`world.viewport`) —, a texture a
 *  view placed on the canvas took first this task, with `encoder` — the placed view's own, its
 *  rectangle drawn after it in the same command buffer, no submit more —: the texture is the
 *  canvas's from then on (`adopt`), and holds that image once submitted. False while the program
 *  compiles — the image not even asked —, or where there is none to put back. */
function keepInto(
  hold: ReturnType<typeof canvasHold>,
  program: ReturnType<typeof createPresent>,
  canvas: HTMLCanvasElement,
  encoder: GPUCommandEncoder,
  texture: GPUTexture,
) {
  const { kept } = hold
  if (!program.ready() || !hold.keeper?.(kept)) return false
  hold.adopt(texture)
  const view = texture.createView(),
    image = kept.image!
  if (!kept.inRect) {
    program.whole(encoder, view, image)
    hold.composed(image, kept.width, kept.height)
    return true
  }
  const { width: across, height: down } = drawingSize(canvas)
  program.at(encoder, view, image, kept.rect, canvas, true)
  hold.composed(image, across, down, kept.rect)
  return true
}

/** What presents an image on `hold`'s canvas with `program`: over the whole canvas, sized to it;
 *  at `at`, a persistent view's rectangle of the canvas, which keeps its size and what else it
 *  shows this frame, inside `frame` filled black where its camera keeps its own shape — or the
 *  canvas's own view's (`owns`, the main view at `world.viewport` or a view's on a canvas of its
 *  own whose camera keeps its own shape), which takes the canvas this frame at the size it is
 *  asked, clears it and places its image, the views placed after it drawn over the rest. Whether
 *  it presented. */
const presentOn =
  (
    canvas: HTMLCanvasElement,
    context: GPUCanvasContext,
    hold: ReturnType<typeof canvasHold>,
    program: ReturnType<typeof createPresent>,
  ) =>
  (
    encoder: GPUCommandEncoder,
    image: GPUTexture,
    width: number,
    height: number,
    at?: PresentRect,
    owns = false,
    frame?: PresentRect,
  ) => {
    if (at && owns) {
      // The canvas's texture is taken only to be drawn into: a program not compiled leaves the
      // canvas the image it shows, never a texture taken and left blank.
      if (!program.ready()) return false
      const { width: across, height: down } = drawingSize(canvas)
      const view = hold.targetView(across, down)
      if (!program.at(encoder, view, image, at, canvas, true)) return false
      hold.composed(image, across, down, at)
      return true
    }
    if (at) {
      // The canvas no longer holds one image whole once this image is submitted.
      hold.drawnOver()
      if (!hold.configured) return false
      // Within a task the canvas hands one texture: one other than the last taken is this task's
      // first, blank — the canvas's own view took none (held on an answer, say) —: the image it
      // shows is put back first, in this encoder (`keepInto`), never a blank canvas with this
      // view alone on it; none to put back, this view draws nothing on it.
      const current = context.getCurrentTexture()
      if (current === hold.shown || keepInto(hold, program, canvas, encoder, current))
        program.at(encoder, current.createView(), image, at, canvas, false, frame)
      return true
    }
    // The canvas holds the image once drawn and submitted only: a program not compiled leaves it
    // to the next frame, the canvas's texture not taken.
    if (!program.ready()) return false
    program.whole(encoder, hold.targetView(width, height), image)
    hold.composed(image, width, height)
    return true
  }

/** The presenter of `hold`'s canvas, its program built (`createGpuPresenter`): one present
 *  program, the whole canvas and a view's rectangle alike (`presentAt.ts`). */
function presenterOf(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  format: GPUTextureFormat,
  hold: ReturnType<typeof canvasHold>,
) {
  const program = createPresent(device, format)
  return {
    canvas,
    targetView: hold.targetView,
    composed: hold.composed,
    holds: hold.holds,
    /** The image encoded was submitted (`canvasRecord`): what it drew on the canvas is held. */
    submitted: hold.submitted,
    /** The image encoded was dropped: the canvas's texture it took and never wrote, if any. */
    dropped: hold.dropped,
    /** What gives back the image the canvas's own view shows, for a view placed on the canvas
     *  that takes its texture first in a task (`keepInto`): the session's, set once. */
    keepWith: hold.keepWith,
    /** Compiles off the frame what presents a view placed at a rectangle of the canvas: asked
     *  when the first one is added, before it presents. */
    preparePlaced: program.prepare,
    present: presentOn(canvas, context, hold, program),
    /** Withdraws the image: nothing that samples the canvas afterwards reads a frame of this
     *  device — at once, or once no session follows on a kept canvas (`closeCanvasImage`). A
     *  canvas another presenter still presents on is left configured (`leave`). */
    dispose() {
      hold.release()
      if (hold.leave()) withdraw(canvas, context)
    },
  }
}
