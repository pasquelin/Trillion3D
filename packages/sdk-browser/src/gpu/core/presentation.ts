import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { sharedGpuDevice } from './sessionHandle.ts'
import { createPresent, type PresentRect } from './presentAt.ts'
import { canvasImageKept, canvasImageReplaced, closeCanvasImage } from './canvasHandover.ts'
import { CANVAS_FORMAT } from './canvasFormat.ts'
import { drawingShown, drawingSize, drawingWithdrawn, presentDrawingSize } from './drawingSize.ts'

/** Configures `context` on `device` itself — WebGPU refuses a session's handle, no `GPUDevice` —:
 *  configuring blanks the canvas, so the image of a closed session stays until this one draws. */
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
}

/** Whether an image held at `rect` — over the whole canvas where `inRect` is false — is where `at`
 *  names, number by number: none, the whole canvas. */
const sameRect = (rect: PresentRect, inRect: boolean, at: PresentRect | undefined) =>
  at
    ? inRect &&
      rect.x === at.x &&
      rect.y === at.y &&
      rect.width === at.width &&
      rect.height === at.height
    : !inRect

/** What a presenter knows of its canvas: whether it is configured — at once, or at the first
 *  present for a canvas that keeps a closed session's image —, the image the canvas holds at its
 *  size, over it whole or at a rectangle of it the rest cleared (the canvas's own view's,
 *  `presentOn`) — nothing once anything else may have reached it —, and the canvas texture that
 *  image was last drawn into: a view is placed on it alone. */
function canvasHold(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  format: GPUTextureFormat,
) {
  let configured = false,
    heldImage: GPUTexture | undefined,
    heldWidth = 0,
    heldHeight = 0,
    inRect = false,
    shown: GPUTexture | undefined
  const rect: PresentRect = { x: 0, y: 0, width: 0, height: 0 }
  const forget = () => void (heldImage = undefined)
  const configure = () => {
    if (configured) return
    configureCanvas(device, canvas, context, format)
    configured = true
  }
  if (!canvasImageKept(canvas)) configure()
  return joined({
    get configured() {
      return configured
    },
    get shown() {
      return shown
    },
    forget,
    /** The whole canvas's texture this frame, blank until a composition fills it (`composed`). */
    targetView(width: number, height: number) {
      configure()
      forget()
      presentDrawingSize(canvas, width, height)
      // The canvas shows this presenter's images from now on: said once, at its first.
      if (!shown) drawingShown(canvas)
      shown = context.getCurrentTexture()
      return shown.createView()
    },
    /** `image` was just drawn over the whole canvas of `width` × `height` — or at `at` of it, the
     *  rest cleared —: the canvas holds it. */
    composed(image: GPUTexture, width: number, height: number, at?: PresentRect) {
      heldImage = image
      heldWidth = width
      heldHeight = height
      inRect = !!at
      if (at) Object.assign(rect, at)
    },
    /** Whether the canvas still shows `image` as `composed` drew it: whole at `width` × `height` and
     *  at that size, or at `at` of a canvas at the size asked of it (`drawingSize`). */
    holds(image: GPUTexture, width: number, height: number, at?: PresentRect) {
      const size = at ? drawingSize(canvas) : undefined,
        across = size ? size.width : width,
        down = size ? size.height : height
      return (
        heldImage === image &&
        heldWidth === across &&
        heldHeight === down &&
        canvas.width === across &&
        canvas.height === down &&
        sameRect(rect, inRect, at)
      )
    },
    /** Nothing shown any more. */
    release() {
      shown = undefined
      forget()
    },
  })
}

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
 *  held frame that would copy that same image again encodes nothing. */
export function createGpuPresenter(device: GPUDevice, canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgpu')
  if (!context) throw new Error('WEBGPU_CANVAS_UNAVAILABLE')
  const format = CANVAS_FORMAT
  const hold = canvasHold(device, canvas, context, format)
  try {
    return presenterOf(device, canvas, context, format, hold)
  } catch (error) {
    if (hold.configured) context.unconfigure()
    throw error
  }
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
      const { width: across, height: down } = drawingSize(canvas)
      const view = hold.targetView(across, down)
      if (!program.at(encoder, view, image, at, canvas, true)) return false
      hold.composed(image, across, down, at)
      return true
    }
    if (at) {
      // Not this frame's whole image (its targets still asked, say): the canvas keeps the
      // last frame it showed, never a blank one with this view alone on it. Either way the
      // canvas no longer holds one image whole.
      hold.forget()
      if (!hold.configured) return false
      const current = context.getCurrentTexture()
      if (current === hold.shown)
        program.at(encoder, current.createView(), image, at, canvas, false, frame)
      return true
    }
    // The canvas holds the image once drawn only: a program not compiled leaves it to the next frame.
    if (!program.whole(encoder, hold.targetView(width, height), image)) return false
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
    /** What the canvas shows is no longer known: a frame was drawn, which presents its own. */
    forget: hold.forget,
    /** Compiles off the frame what presents a view placed at a rectangle of the canvas: asked
     *  when the first one is added, before it presents. */
    preparePlaced: program.prepare,
    present: presentOn(canvas, context, hold, program),
    /** Withdraws the image: nothing that samples the canvas afterwards reads a frame of this
     *  device — at once, or once no session follows on a kept canvas (`closeCanvasImage`). */
    dispose() {
      hold.release()
      if (hold.configured) withdraw(canvas, context)
    },
  }
}
