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

/** An image a canvas holds, or one drawn on it: at its size, over it whole or at a rectangle of
 *  it the rest cleared (`inRect`, `rect`). */
type CanvasImage = {
  image?: GPUTexture
  width: number
  height: number
  inRect: boolean
  rect: PresentRect
}
const canvasImage = (): CanvasImage => ({
  width: 0,
  height: 0,
  inRect: false,
  rect: { x: 0, y: 0, width: 0, height: 0 },
})

/** Whether `canvas` still shows `image` as `held` says it was submitted: whole at `width` ×
 *  `height` and at that size, or at `at` of a canvas at the size asked of it (`drawingSize`). */
function showsImage(
  canvas: HTMLCanvasElement,
  held: CanvasImage,
  image: GPUTexture,
  width: number,
  height: number,
  at?: PresentRect,
) {
  const size = at ? drawingSize(canvas) : undefined,
    across = size ? size.width : width,
    down = size ? size.height : height
  return (
    held.image === image &&
    held.width === across &&
    held.height === down &&
    canvas.width === across &&
    canvas.height === down &&
    sameRect(held.rect, held.inRect, at)
  )
}

/**
 * The image a canvas holds (`holds`), written at the submit that carries an image to it alone
 * (`submitted`): what the image being encoded draws there (`composed`, `drawnOver`) is the
 * canvas's once it is submitted, and nothing once it is dropped (`dropped`), which hands back the
 * canvas texture it took (`taken`) and never wrote — shown blank at the end of the task unless an
 * image is drawn into it. Taking a texture replaces what the canvas shows (WebGPU): from then on it
 * holds no image known.
 */
function canvasRecord(canvas: HTMLCanvasElement) {
  const held = canvasImage(),
    drawn = canvasImage()
  let over = false,
    unwritten: GPUTexture | undefined
  const undrawn = () => void ((drawn.image = undefined), (over = false))
  return {
    /** The canvas's texture this frame was taken: blank until an image submitted writes it. */
    taken(texture: GPUTexture) {
      held.image = undefined
      unwritten = texture
    },
    /** `image` is drawn by the image being encoded over the whole canvas of `width` × `height` —
     *  or at `at` of it, the rest cleared —: the canvas holds it once that image is submitted. */
    composed(image: GPUTexture, width: number, height: number, at?: PresentRect) {
      drawn.image = image
      drawn.width = width
      drawn.height = height
      drawn.inRect = !!at
      if (at) Object.assign(drawn.rect, at)
    },
    /** A view is drawn over a rectangle of the canvas by the image being encoded: once it is
     *  submitted, the canvas holds no one image whole. */
    drawnOver: () => void (over = true),
    /** An image was submitted: what it drew on the canvas is what the canvas holds; one that drew
     *  nothing there but wrote the display it showed (`written`) leaves it holding no image known. */
    submitted(written?: GPUTexture) {
      const rewritten = !drawn.image && !!written && written === held.image
      if (drawn.image) {
        held.image = drawn.image
        held.width = drawn.width
        held.height = drawn.height
        held.inRect = drawn.inRect
        Object.assign(held.rect, drawn.rect)
        unwritten = undefined
      }
      if (over || rewritten) held.image = undefined
      undrawn()
    },
    /** The image being encoded was dropped: what the canvas holds stays as it was; the texture it
     *  took and never wrote, handed back. */
    dropped() {
      undrawn()
      const left = unwritten
      unwritten = undefined
      return left
    },
    /** Whether the canvas still shows `image` as it was submitted (`showsImage`). */
    holds: (image: GPUTexture, width: number, height: number, at?: PresentRect) =>
      showsImage(canvas, held, image, width, height, at),
    /** Nothing held, drawn nor taken any more. */
    cleared() {
      held.image = unwritten = undefined
      undrawn()
    },
  }
}

/** What a presenter knows of its canvas: whether it is configured — at once, or at the first
 *  present for a canvas that keeps a closed session's image —, the image the canvas holds
 *  (`canvasRecord`) — nothing once anything else may have reached it —, and the canvas texture that
 *  image was last drawn into: a view is placed on it alone. */
function canvasHold(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  context: GPUCanvasContext,
  format: GPUTextureFormat,
) {
  let configured = false,
    shown: GPUTexture | undefined,
    keeper: CanvasKeeper | undefined
  const record = canvasRecord(canvas)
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
    /** What gives back the image the canvas's own view shows (`keepWith`). */
    get keeper() {
      return keeper
    },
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

/** What gives back the image the canvas's own view shows — the display that holds it, composed
 *  again where it went to the canvas alone, at its size —, none where none holds one. */
export type CanvasKeeper = () => { image: GPUTexture; width: number; height: number } | undefined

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

/** The image the canvas's own view shows (`keepWith`) drawn whole into `texture`, a texture a view
 *  placed on the canvas took first this task, with `encoder` — the placed view's own, its
 *  rectangle drawn after it in the same command buffer, no submit more —: the texture is the
 *  canvas's from then on (`adopt`), and holds that image once submitted. False where there is none
 *  to put back, or the program compiles. */
function keepInto(
  hold: ReturnType<typeof canvasHold>,
  program: ReturnType<typeof createPresent>,
  encoder: GPUCommandEncoder,
  texture: GPUTexture,
) {
  const kept = hold.keeper?.()
  if (!kept || !program.ready()) return false
  hold.adopt(texture)
  program.whole(encoder, texture.createView(), kept.image)
  hold.composed(kept.image, kept.width, kept.height)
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
      if (current === hold.shown || keepInto(hold, program, encoder, current))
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
     *  device — at once, or once no session follows on a kept canvas (`closeCanvasImage`). */
    dispose() {
      hold.release()
      if (hold.configured) withdraw(canvas, context)
    },
  }
}
