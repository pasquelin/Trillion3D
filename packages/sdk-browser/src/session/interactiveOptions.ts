import { isImageSize } from '../../../math/src/scalar/integers.ts'
import { explorerSwitch } from '../../../sdk-core/src/runtime/explorerSwitches.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import type { MeasuredWorldOptions } from './options.ts'
import { devicePixels, pixelRatioOf } from './engine/common.ts'

/** The canvas's size on one axis: the one the host set, else its CSS box's, whole pixels. Read
 *  without allocating: the loop measures at every frame (`interactiveResize.ts`). */
export const measuredAxis = (set: number | undefined, box: number) => set ?? Math.floor(box)

/** CSS owns layout; drawing-buffer attributes must never resize the observed layout. */
export function interactiveSize(canvas: HTMLCanvasElement, options: MeasuredWorldOptions) {
  const width = measuredAxis(options.width, canvas.clientWidth)
  const height = measuredAxis(options.height, canvas.clientHeight)
  const pixelRatio = pixelRatioOf(options, canvas.ownerDocument.defaultView)
  if (!isImageSize(width, height))
    throw new EngineError(
      'INVALID_VIEWPORT',
      'Give the canvas a positive CSS size or explicit dimensions',
    )
  if (!Number.isFinite(pixelRatio) || pixelRatio <= 0)
    throw new EngineError('INVALID_PIXEL_RATIO', 'Pixel ratio must be finite and positive')
  if (devicePixels(width, pixelRatio) < 1 || devicePixels(height, pixelRatio) < 1)
    throw new EngineError(
      'INVALID_VIEWPORT',
      'Canvas drawing buffer must contain at least one pixel',
    )
  return { width, height, pixelRatio }
}

/** The session's own options: a session that runs its own loop sized from the canvas's CSS box
 *  and the display's ratio (`interactiveSize`), one its page leads as the host gave them. A copy
 *  either way: the session writes what it measures into its options (`canvasFollower`) and reads
 *  the host's for what the host set — the same object, the first size measured would read as the
 *  host's and the canvas never be followed again. */
export function interactiveOptions(canvas: HTMLCanvasElement, options: MeasuredWorldOptions) {
  if (!explorerSwitch(options, 'interactive')) return { ...options }
  if (!canvas.ownerDocument.defaultView)
    throw new EngineError('CANVAS_WINDOW_UNAVAILABLE', 'Interactive rendering requires a window')
  return { ...options, ...interactiveSize(canvas, options) }
}

/** Refuses a fixed time step (`WorldOptions.fixedTimeStep`) that is not a finite number of
 *  milliseconds above zero: a world on it would never live a frame, or live it backwards. */
export function checkFixedTimeStep(step: number | undefined) {
  if (step !== undefined && !(Number.isFinite(step) && step > 0))
    throw new EngineError(
      'INVALID_FIXED_TIME_STEP',
      'A fixed time step is a finite number of milliseconds above zero',
    )
}
