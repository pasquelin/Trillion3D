import { askDrawingSize, drawingSize } from '../../gpu/core/drawingSize.ts'
import { devicePixels, pixelRatioOf } from '../engine/common.ts'
import type { EngineView } from '../engine/types.ts'
import { canvasPixels, constrainedRect, rectDrawnSize, rectOnCanvas } from './viewRect.ts'
import type { ShapedCamera } from './viewRect.ts'
import type { ViewRect } from './views.ts'

/** The shape `camera` keeps its picture at (`Camera.constrainAspectRatio`), `NaN` for none: what a
 *  view is measured again for when it moves. */
export const shapeOf = (camera: ShapedCamera) =>
  camera.constrainAspectRatio ? camera.aspect : Number.NaN

/** Whether two rectangles are one, none being one too. */
export const sameRect = (a: ViewRect | undefined, b: ViewRect | undefined) =>
  a === b ||
  (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)

/** A rectangle each measure copies before it writes. */
const NONE: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/** What measuring a view reads of the world: its canvas and its pixel ratio option. */
type MeasuringWorld = { canvas: HTMLCanvasElement; pixelRatio: number | undefined }

/** What measuring a view reads and writes of it (`views.ts`). */
export type MeasuredView = {
  canvas: HTMLCanvasElement
  viewport: ViewRect | undefined
  camera: ShapedCamera
  handle: EngineView | undefined
  /** Its picture's size, canvas pixels. */
  size: [number, number]
  /** The world's canvas buffer size a rectangle view was last measured over. */
  measuredOver: [number, number]
  /** The shape its camera kept at its last measure (`shapeOf`). */
  shapedAt: number
  /** Whether its own canvas's drawing size is asked, once a camera that keeps its own shape drew
   *  in it: the canvas then keeps its whole size whatever its picture's. */
  asksSize: boolean
}

/** A view on a canvas of its own: its CSS box at the ratio; for a camera that keeps its own shape,
 *  that box asked of the canvas and the picture at the shape inside it (`constrainedRect`). */
function measureOwn(world: MeasuringWorld, record: MeasuredView, shape: number) {
  const r = pixelRatioOf(world, world.canvas.ownerDocument?.defaultView)
  const width = Math.max(1, devicePixels(record.canvas.clientWidth, r)),
    height = Math.max(1, devicePixels(record.canvas.clientHeight, r))
  const shaped = !Number.isNaN(shape)
  if (shaped || record.asksSize) {
    record.asksSize = true
    askDrawingSize(record.canvas, width, height)
  }
  const rect = constrainedRect({ x: 0, y: 0, width, height }, shape, { ...NONE })
  record.size[0] = rect.width
  record.size[1] = rect.height
  if (shaped) record.handle?.resize(rect.width, rect.height, rect)
  else record.handle?.resize(...record.size)
  return undefined
}

/** A view over a rectangle of the world's canvas: that rectangle in canvas pixels; for a camera
 *  that keeps its own shape, the picture at the shape inside it, the rectangle its frame. */
function measurePlaced(canvas: HTMLCanvasElement, record: MeasuredView, shape: number) {
  const drawn = drawingSize(canvas),
    viewport = record.viewport!
  record.measuredOver[0] = drawn.width
  record.measuredOver[1] = drawn.height
  if (Number.isNaN(shape)) {
    const rect = rectOnCanvas(canvas, viewport, { ...NONE })
    rectDrawnSize(canvas, viewport, record.size)
    record.handle?.resize(record.size[0], record.size[1], rect)
    return rect
  }
  const frame = canvasPixels(canvas, viewport, { ...NONE }),
    rect = constrainedRect(frame, shape, { ...NONE })
  record.size[0] = rect.width
  record.size[1] = rect.height
  record.handle?.resize(rect.width, rect.height, rect, frame)
  return rect
}

/** The view's picture, canvas pixels — its own canvas's CSS box at the ratio, or its rectangle of
 *  the world's canvas at that canvas's own scale, at its camera's shape inside either where the
 *  camera keeps one —, handed to its engine view; returns the rectangle, for a view over a
 *  viewport. */
export function measureView(world: MeasuringWorld, record: MeasuredView) {
  const shape = (record.shapedAt = shapeOf(record.camera))
  return record.viewport
    ? measurePlaced(world.canvas, record, shape)
    : measureOwn(world, record, shape)
}
