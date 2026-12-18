import { drawingSize } from '../../gpu/core/drawingSize.ts'
import type { ViewRect } from './views.ts'

/** The scale `canvas` is drawn at over its CSS box (`drawingSize`), across then down. */
const scale: [number, number] = [1, 1]

/** The scale `canvas` is drawn at over its CSS box, canvas pixels a CSS pixel, across then down,
 *  written into `scale`: what turns a rectangle of the box into canvas pixels and back. */
function canvasScale(canvas: HTMLCanvasElement) {
  const drawn = drawingSize(canvas)
  scale[0] = drawn.width / Math.max(1, canvas.clientWidth)
  scale[1] = drawn.height / Math.max(1, canvas.clientHeight)
  return scale
}

/**
 * `rect`, a rectangle of `canvas`'s CSS box, in its canvas pixels — at the scale the canvas is
 * drawn at over that box (`drawingSize`) —, written into `into`: where a view over that rectangle
 * presents (`world.addView({ viewport })`, `world.viewport`).
 */
export function rectOnCanvas(canvas: HTMLCanvasElement, rect: ViewRect, into: ViewRect) {
  const [sx, sy] = canvasScale(canvas)
  into.x = rect.x * sx
  into.y = rect.y * sy
  into.width = rect.width * sx
  into.height = rect.height * sy
  return into
}

const scratch: ViewRect = { x: 0, y: 0, width: 0, height: 0 },
  size: [number, number] = [1, 1]

/** The whole canvas pixels a view over `rect` of `canvas` is drawn at (`rectOnCanvas`), one at least
 *  each way, written into `into`. */
export function rectDrawnSize(canvas: HTMLCanvasElement, rect: ViewRect, into: [number, number]) {
  const placed = rectOnCanvas(canvas, rect, scratch)
  into[0] = Math.max(1, Math.round(placed.width))
  into[1] = Math.max(1, Math.round(placed.height))
  return into
}

/** The shape a view over `rect` of `canvas` is drawn at, its width over its height: what its camera
 *  is fitted to and a ray through it is cast at. */
export function rectAspect(canvas: HTMLCanvasElement, rect: ViewRect) {
  const [width, height] = rectDrawnSize(canvas, rect, size)
  return width / height
}

/** What shapes the picture a camera draws: whether it keeps a shape of its own, and that shape. */
export type ShapedCamera = { readonly constrainAspectRatio: boolean; readonly aspect: number }

/**
 * The part of `rect`, whole pixels, a picture of `aspect` (its width over its height) is drawn at,
 * centred, the rest black bars, written into `into`:
 * `rect` itself where the two shapes differ by 0.01 or less; else its whole width, bars above and
 * below, for a wider picture, its whole height, bars at the sides, for a narrower one, the other
 * side rounded, one pixel at least. An `aspect` that is no number above 0 shapes nothing.
 */
export function constrainedRect(rect: ViewRect, aspect: number, into: ViewRect) {
  const { x, y, width, height } = rect
  into.x = x
  into.y = y
  into.width = width
  into.height = height
  const difference = aspect - width / height
  if (!(aspect > 0 && Math.abs(difference) > 0.01)) return into
  if (difference > 0) {
    into.height = Math.max(1, Math.round(width / aspect))
    into.y = y + Math.round((height - into.height) / 2)
  } else {
    into.width = Math.max(1, Math.round(height * aspect))
    into.x = x + Math.round((width - into.width) / 2)
  }
  return into
}

/** `rect` of `canvas` — none, the whole canvas —, in whole canvas pixels as the present places it,
 *  one at least each way, written into `into`. */
export function canvasPixels(
  canvas: HTMLCanvasElement,
  rect: ViewRect | undefined,
  into: ViewRect,
) {
  if (rect) rectOnCanvas(canvas, rect, into)
  else {
    const drawn = drawingSize(canvas)
    into.x = into.y = 0
    into.width = drawn.width
    into.height = drawn.height
  }
  into.x = Math.round(into.x)
  into.y = Math.round(into.y)
  into.width = Math.max(1, Math.round(into.width))
  into.height = Math.max(1, Math.round(into.height))
  return into
}

/**
 * The rectangle of `canvas`, CSS pixels, a view over `rect` — none, the whole canvas — draws its
 * picture at through `camera`: `rect` itself, unless the camera keeps its own shape
 * (`Camera.constrainAspectRatio`), then the part of it at the camera's `aspect`, centred, in whole
 * canvas pixels (`constrainedRect`), written into `into`. What the image is drawn at, and what a
 * pointer and a ray are read in.
 */
export function drawnRect(
  canvas: HTMLCanvasElement,
  rect: ViewRect | undefined,
  camera: ShapedCamera,
  into: ViewRect,
) {
  if (!camera.constrainAspectRatio) return rect
  constrainedRect(canvasPixels(canvas, rect, into), camera.aspect, into)
  const [sx, sy] = canvasScale(canvas)
  into.x /= sx
  into.y /= sy
  into.width /= sx
  into.height /= sy
  return into
}
