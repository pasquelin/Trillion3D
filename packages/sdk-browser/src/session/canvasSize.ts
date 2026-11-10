import { isImageSize } from '../../../math/src/scalar/integers.ts'
import { explorerSwitch } from '../../../sdk-core/src/runtime/explorerSwitches.ts'
import { measuredAxis } from './interactiveOptions.ts'
import type { MeasuredWorldOptions } from './options.ts'

/** Whether `canvas` has a size to open on: the page's dimensions, else its CSS box's. */
const sized = (canvas: HTMLCanvasElement, options: MeasuredWorldOptions) =>
  isImageSize(
    measuredAxis(options.width, canvas.clientWidth),
    measuredAxis(options.height, canvas.clientHeight),
  )

/**
 * Settles once `canvas` has a size an interactive session can open on, as a viewport waits for
 * its size before it draws: at once where it has one, where the page gave both dimensions (a
 * wrong one is then refused by `interactiveSize`), or where the browser cannot watch it; else at
 * the first resize that gives its CSS box a size (`ResizeObserver`). A canvas laid out late — in a
 * panel still closed, a tab not shown — opens then, never refused. `options.signal` ends the wait.
 */
export function sizedCanvas(canvas: HTMLCanvasElement, options: MeasuredWorldOptions) {
  const given = options.width !== undefined && options.height !== undefined
  if (!explorerSwitch(options, 'interactive') || given || sized(canvas, options))
    return Promise.resolve()
  const Observer = canvas.ownerDocument.defaultView?.ResizeObserver
  if (!Observer) return Promise.resolve()
  return new Promise<void>((done, fail) => {
    const { signal } = options
    const end = () => (observer.disconnect(), signal?.removeEventListener('abort', aborted))
    const aborted = () => (end(), fail(signal!.reason))
    const observer = new Observer(() => {
      if (!sized(canvas, options)) return
      end()
      done()
    })
    observer.observe(canvas)
    signal?.addEventListener('abort', aborted, { once: true })
  })
}
