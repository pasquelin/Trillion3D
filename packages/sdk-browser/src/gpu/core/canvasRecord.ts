import type { PresentRect } from './presentAt.ts'
import { drawingSize } from './drawingSize.ts'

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
export type CanvasImage = {
  image?: GPUTexture
  width: number
  height: number
  inRect: boolean
  rect: PresentRect
}
/** A record of an image on a canvas, none written yet: made once, written in place after. */
export const canvasImage = (): CanvasImage => ({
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
export function canvasRecord(canvas: HTMLCanvasElement) {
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
     *  nothing there but wrote the display it showed (`written`) leaves it holding no image known.
     *  The texture it took is written, whatever it drew there — a texture is taken only to be drawn
     *  into: the frame-difference and atlas views draw their own picture —, never handed back. */
    submitted(written?: GPUTexture) {
      const rewritten = !drawn.image && !!written && written === held.image
      if (drawn.image) {
        held.image = drawn.image
        held.width = drawn.width
        held.height = drawn.height
        held.inRect = drawn.inRect
        Object.assign(held.rect, drawn.rect)
      }
      if (over || rewritten) held.image = undefined
      unwritten = undefined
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
