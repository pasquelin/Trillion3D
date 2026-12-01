import { families } from '../../host/families.ts'
import { engineErrorOf } from '../../../../../sdk-core/src/contracts/errorCodes.ts'
import type { LoadingIndicator } from './indicator.ts'
import { loadingWord } from './pageWords.ts'
import type { WorldOptions } from '../options.ts'
import type { WorldDevice } from '../sharedDevice.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import {
  createWorldLoading,
  type FirstImageFields,
  type LoadingIndicatorOptions,
  type LoadingWords,
  type WorldLoading,
  type WorldLoadingState,
} from './state.ts'

/**
 * Shows the engine's loading indicator over `canvas`, a canvas of a document, as its world's
 * `loading` changes, unless the page said no (`option` false): a page that draws its own reads
 * `world.loading`. Its code is a family of its own (`indicator.ts`), fetched the first time
 * something is to be shown — a world that turns it off downloads none of it —, beside the
 * world's own work, which it never delays. Where no document holds the canvas — a headless world,
 * a worker, a bench under Node that turns it off — nothing is made.
 */
function followLoading(
  canvas: HTMLCanvasElement,
  loading: WorldLoadingState,
  option: LoadingIndicatorOptions | undefined,
) {
  if (option === false || !canvas.ownerDocument?.defaultView) return
  // `null`, from a page in JavaScript, reads as an option not given.
  const own = typeof option === 'object' && option !== null ? option.words : undefined
  // Its words read as it writes: the world's own, else the page's (`setLoadingWords`).
  const words = (key: keyof LoadingWords) => loadingWord(own, key)
  let shown: LoadingIndicator | null = null,
    asked = false
  const seen = (state: WorldLoading) => {
    if (shown) return shown.show(state)
    if (asked || (!state.waiting && !state.fault)) return
    asked = true
    families.loadingIndicator.load().then(
      ({ mountLoading }) => {
        if (loading.closed) return
        shown = mountLoading(canvas, words)
        shown.show(loading.read())
      },
      // Not come, said as a notice (`aside`): the next change asks it again.
      () => void (asked = false),
    )
  }
  loading.listen(seen)
  seen(loading.read())
}

/** A world's loading (`state.ts`), on what draws it: its `device` granted heard — a grant
 *  refused said as a failed opening —, whether it draws its frames now (`drawing`,
 *  `world.drawing`), its `frames` until its first image, the run-time `fields`
 *  that image waits for as its engine reads them (`Engine.firstImageFields`), and the engine's
 *  indicator over its `canvas`, unless the page said no (`WorldOptions.loadingIndicator`). A
 *  headless world draws nothing, and waits for nothing but its loads. */
export function worldLoadingOf(
  {
    canvas,
    frames,
    device,
    fields,
    drawing,
  }: {
    canvas: HTMLCanvasElement
    drawing?: () => boolean
    frames: { add(hook: (frame: { metrics: FrameMetrics }) => void): () => void }
    device: Pick<WorldDevice, 'ready'>
    fields?: () => FirstImageFields
  },
  options: Pick<WorldOptions, 'loadingIndicator'>,
  headless: unknown,
) {
  const loading = createWorldLoading({ draws: !headless, drawing, onFrame: frames.add, fields })
  if (headless) return loading
  device.ready.then(
    () => loading.granted(),
    (cause: unknown) =>
      loading.failed(engineErrorOf(cause, 'SESSION_OPEN_FAILED', 'No graphics device was granted')),
  )
  followLoading(canvas, loading, options.loadingIndicator)
  return loading
}

/** Settles once the world's first image is shown (`WorldLoading.opening` over, no fault standing):
 *  at once where it was; never for a world closed before it. */
export function firstImageShown(loading: WorldLoadingState): Promise<void> {
  const shown = ({ opening, fault }: WorldLoading) => !opening && !fault && !loading.closed
  if (shown(loading.read())) return Promise.resolve()
  return new Promise((resolve) => {
    const unhear = loading.listen((state) => {
      if (!shown(state)) return
      unhear()
      resolve()
    })
  })
}
