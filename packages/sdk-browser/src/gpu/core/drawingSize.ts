/**
 * THE SIZE A CANVAS IS DRAWN AT, apart from the drawing buffer it has. Sizing a canvas blanks it,
 * and an image of a new size may come frames later: a canvas sized as soon as its box moved would
 * show nothing all that time. So while a canvas shows an image, a new size is only asked
 * (`askDrawingSize`): what the session draws at reads it (`drawingSize`), and the canvas takes it
 * with the first image presented at it (`presentDrawingSize`, the presenter's), the image drawn over
 * it in the same task — meanwhile its buffer stays, scaled to its CSS box, while the size moves too
 * (`../../frame/prepare/displayMoving.ts`). While it shows none, nothing is lost: it is
 * sized at once, so the session's first measure still sees whether its box follows its buffer
 * (`../../session/interactiveResize.ts`). The views drawn on canvases of their own are sized by
 * their presenters the same way.
 */

/** A canvas, as far as its size goes. */
type Sized = { width: number; height: number }

/** The size each canvas was last asked to be drawn at. */
const asked = new WeakMap<Sized, Sized>()
/** The canvases showing an image a presenter drew (`drawingShown`), till it is withdrawn
 *  (`drawingWithdrawn`). */
const showing = new WeakSet<Sized>()

/** The size `canvas` is drawn at, in canvas pixels: the one last asked, else the buffer it has.
 *  Nothing allocated: the record itself, or the canvas. */
export const drawingSize = (canvas: Sized): Readonly<Sized> => asked.get(canvas) ?? canvas

/** Asks `canvas` to be drawn at `width × height`: sized at once while it shows no image, else by
 *  the first image presented at that size (`presentDrawingSize`). */
export function askDrawingSize(canvas: Sized, width: number, height: number) {
  let size = asked.get(canvas)
  if (!size) asked.set(canvas, (size = { width, height }))
  size.width = width
  size.height = height
  if (showing.has(canvas)) return
  canvas.width = width
  canvas.height = height
}

/** An image of `width × height` is drawn over the whole of `canvas` in this task: the canvas takes
 *  its size, which blanks it only where the image follows. */
export function presentDrawingSize(canvas: Sized, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
}

/** `canvas` shows an image a presenter drew. */
export const drawingShown = (canvas: Sized) => void showing.add(canvas)

/** `canvas` shows no image any more, withdrawn by the last presenter on it: blank, it takes the
 *  size last asked at once — none waits for an image —, and a size asked from now on as well. */
export function drawingWithdrawn(canvas: Sized) {
  showing.delete(canvas)
  const size = asked.get(canvas)
  if (size) presentDrawingSize(canvas, size.width, size.height)
}
