import { drawingSize } from '../../gpu/core/drawingSize.ts'
import type { ViewRect } from './views.ts'

/**
 * `rect`, a rectangle of `canvas`'s CSS box, in its canvas pixels — at the scale the canvas is
 * drawn at over that box (`drawingSize`) —, written into `into`: where a view over that rectangle
 * presents (`world.addView({ viewport })`, `world.viewport`).
 */
export function rectOnCanvas(canvas: HTMLCanvasElement, rect: ViewRect, into: ViewRect) {
  const drawn = drawingSize(canvas)
  const sx = drawn.width / Math.max(1, canvas.clientWidth),
    sy = drawn.height / Math.max(1, canvas.clientHeight)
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
