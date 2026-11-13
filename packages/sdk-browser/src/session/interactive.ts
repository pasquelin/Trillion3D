import { createExplorerFrameScheduler } from '../frame/schedule/frameScheduler.ts'
import type { MeasuredWorldOptions } from './options.ts'
import type { createExplorerApi } from '../api/api.ts'
import type { SessionRuntime } from '../frame/schedule/sessionRuntime.ts'
import { sayFatal, type ExplorerEmitters } from './session.ts'
import { canvasFollower, interactiveResize, type ResizeWiring } from './interactiveResize.ts'

type Explorer = ReturnType<typeof createExplorerApi>

/** What the loop reads: the session, its explorer and window, the host's options, the failure. */
type LoopWiring = Omit<ResizeWiring, 'scheduler'>

/** Captures in flight: an image asked meanwhile draws nothing and is owed (`captureDrawing`), so
 *  the loop draws nothing until the last one asks the view back. */
type Captures = { count: number }

/** The loop stops for good: said on the console too, or the canvas would freeze without a word,
 *  and reported to the page as an uncaught error is, so its own error watcher can name it. */
function reportFailure(view: Window, events: ExplorerEmitters, error: unknown) {
  console.error('[trillion3d] Automatic rendering stopped', error)
  view.reportError?.(error)
  sayFatal(events, 'INTERACTIVE_RENDER_FAILED', String(error), {
    phase: 'interactive-render-failed',
    message: 'Automatic rendering stopped',
    context: { error: String(error) },
  })
}

/** The loop's frame scheduler on `view`: a frame draws the explorer unless a capture or a family
 *  is on its way, or the engine holds it to measure the display. */
/** Whether the loop holds its frame: a capture in flight, a family the frame draws with on its
 *  way, or a wait for pages drawing its images (`familyUse.ts`): not drawn, nor stepped. */
const held = (runtime: SessionRuntime, captures: Captures) =>
  captures.count > 0 || !!runtime.frameWaits()

/** One frame of the loop: the host's prologue, the draw, the host's epilogue. Drawn whether or not
 *  the host listens: `onFrame?.(render())` would skip the render itself. */
function drawFrame({ explorer, original }: LoopWiring, follow?: () => boolean) {
  original.beforeFrame?.()
  // The canvas's box, read at each frame as a native viewport reads its window's at each tick,
  // after the host's prologue: a box the page moved since the last frame — a panel dragged — is
  // drawn at this frame, never one later, shown meanwhile stretched to it (`ResizeObserver`
  // answers after it).
  follow?.()
  const metrics = explorer.render()
  original.onFrame?.(metrics)
}

function loopScheduler(loop: LoopWiring, captures: Captures, follow: () => boolean) {
  const { view, runtime, fail } = loop
  return createExplorerFrameScheduler({
    request: view.requestAnimationFrame.bind(view),
    cancel: view.cancelAnimationFrame.bind(view),
    render: (afterUpdate) => {
      // A frame drawn after its tick's rendering update dates its image there again, held or not:
      // a loop held since its tick draws none, the date left as a held tick's frame leaves it.
      if (afterUpdate) runtime.engine.beginsAfterUpdate()
      if (held(runtime, captures)) return
      // Before its first image, a frame the engine holds to measure the display draws nothing.
      if (!runtime.engine.holdsFrame()) drawFrame(loop, follow)
    },
    // A display frame the engine's frame cap leaves out draws and counts nothing. A frame that
    // would not draw anyway — a capture, a family on its way — is not the engine's to leave out.
    skip: () => !held(runtime, captures) && runtime.engine.skipsFrame(),
    // A frame whose image waits for a later tick's slot is drawn after this tick's rendering
    // update, the image the tick put on the canvas handed first; its hooks with it.
    later: () => !held(runtime, captures) && runtime.engine.drawsAfterUpdate(),
    pending: () => (captures.count ? Promise.resolve(false) : runtime.pendingFrame()),
    error: fail,
  })
}

/** A capture puts the view back without what frames build up (the effect chain, the temporal
 *  accumulation, the water): the loop draws it again once it is over. */
function wrapCaptures(
  explorer: Explorer,
  captures: Captures,
  invalidate: () => void,
  reference: boolean,
) {
  const aside = <T>(take: () => Promise<T>) => {
    captures.count++
    return new Promise<T>((taken) => taken(take())).finally(() => {
      captures.count--
      invalidate()
    })
  }
  const { captureView, captureSurfaceView } = explorer
  explorer.captureView = (width, height, view) => aside(() => captureView(width, height, view))
  explorer.captureSurfaceView = (pose, size) => aside(() => captureSurfaceView(pose, size))
  // The reference capture draws the main view itself: the loop draws none meanwhile.
  if (reference) {
    const { capture } = explorer
    explorer.capture = (size) => aside(() => capture(size))
  }
}

/** Opt-in browser lifecycle. Manual sessions never install listeners or schedule a frame. */
export function startInteractiveExplorer(
  explorer: Explorer,
  runtime: SessionRuntime,
  original: MeasuredWorldOptions,
  events: ExplorerEmitters,
  follow = canvasFollower(runtime, explorer, original),
) {
  const { canvas, options, ownedControls } = runtime
  const view = canvas.ownerDocument.defaultView!
  const fail = (error: unknown) => reportFailure(view, events, error)
  const captures: Captures = { count: 0 }
  const loop: LoopWiring = { original, runtime, explorer, view, fail }
  const scheduler = loopScheduler(loop, captures, follow)
  const invalidate = scheduler.invalidate
  const resizing = interactiveResize({ ...loop, scheduler }, follow)
  const abort = () => explorer.dispose()
  ownedControls.push({
    dispose() {
      scheduler.dispose()
      resizing.dispose()
      options.signal?.removeEventListener('abort', abort)
    },
  })
  resizing.watch()
  options.signal?.addEventListener('abort', abort, { once: true })
  options.signal?.throwIfAborted()
  resizing.resize()
  if (!held(runtime, captures)) drawFrame(loop)
  wrapCaptures(explorer, captures, invalidate, !!options.reference)
  invalidate()
  return invalidate
}
