import { createExplorerFrameScheduler } from '../frame/schedule/frameScheduler.ts'
import type { MeasuredWorldOptions } from './options.ts'
import type { createExplorerApi } from '../api/api.ts'
import type { SessionRuntime } from '../frame/schedule/sessionRuntime.ts'
import { sayDegraded, type ExplorerEmitters } from './session.ts'
import { later } from '../frame/scheduling.ts'
import { cpuNow, msSince } from '../diagnostic/time/stopwatch.ts'
import { canvasFollower, interactiveResize, type ResizeWiring } from './interactiveResize.ts'
import { reportUncaught } from '../diagnostic/events/thrown.ts'

type Explorer = ReturnType<typeof createExplorerApi>

/** What the loop reads: the session, its explorer and window, the host's options, the failure,
 *  and a frame drawn whole (`frameFailures`). */
type LoopWiring = Omit<ResizeWiring, 'scheduler'> & { whole: () => void }

/** Captures in flight: an image asked meanwhile draws nothing and is owed (`captureDrawing`), so
 *  the loop draws nothing until the last one asks the view back. */
type Captures = { count: number }

/** The least time between two failures said: one whose words change at every frame is said at
 *  this pace, never at the display's. */
const FAILURE_SAID_MS = 1000

/** The failures said since the loop last drew whole, at most this many: one more forgets the
 *  oldest. */
const SAID_KEPT = 8

/** What a failed frame says — on the console and to the canvas's window as an uncaught error is
 *  (`reportUncaught`), so the page's watcher can name it, and as a failure the view survived
 *  (`degraded`) —, once until the loop drew whole for `FAILURE_SAID_MS` (`whole`, a feedback
 *  answered that long after the last failure): a frame, or a feedback, that fails at every tick
 *  says it once, two that alternate each once, whatever the pace of the frames. Another is said no
 *  sooner than `FAILURE_SAID_MS` after the last one said, the last that came meanwhile then —
 *  unless a newer one was said first: one whose words change at every frame is said at that pace,
 *  in order, and the last is never left unsaid. The loop goes on. */
function frameFailures(view: Window, events: ExplorerEmitters) {
  const said = new Set<string>()
  let failedAt = -Infinity,
    saidAt = -Infinity,
    owing: ReturnType<typeof later> | undefined,
    owedError: unknown,
    owedWords = ''
  const settle = () => {
    clearTimeout(owing)
    owing = owedError = undefined
  }
  function say(error: unknown, words: string) {
    settle()
    said.add(words)
    if (said.size > SAID_KEPT) said.delete(said.values().next().value!)
    saidAt = cpuNow()
    reportUncaught('A frame failed; the next one draws again', error, view)
    sayDegraded(events, 'INTERACTIVE_FRAME_FAILED', words, {
      phase: 'interactive-frame-failed',
      message: 'A frame failed; the loop goes on',
      context: { error: words },
    })
  }
  const sayOwed = () => say(owedError, owedWords)
  return {
    fail(error: unknown) {
      failedAt = cpuNow()
      const words = String(error)
      if (said.has(words)) return
      const wait = FAILURE_SAID_MS - msSince(saidAt)
      if (wait <= 0) return say(error, words)
      owedError = error
      owedWords = words
      owing ??= later(sayOwed, wait)
    },
    /** A frame drew whole: once `FAILURE_SAID_MS` went by since the last failure, one said before
     *  is said again should it come back. */
    whole() {
      if (said.size && msSince(failedAt) >= FAILURE_SAID_MS) said.clear()
    },
    /** The loop is over: a failure owed goes unsaid, and no timer holds the view. */
    dispose: settle,
  }
}

/** Whether the loop holds its frame: a capture in flight, a family the frame draws with on its
 *  way, or a wait for pages drawing its images (`familyUse.ts`): not drawn, nor stepped. */
const held = (runtime: SessionRuntime, captures: Captures) =>
  captures.count > 0 || !!runtime.frameWaits()

/** Whether the loop lives its frame without drawing it: the session does not draw
 *  (`SessionState.drawing`). */
const lives = (runtime: SessionRuntime) => !runtime.state.drawing

/** The answer of a frame that drew nothing — a capture's, one lived without its image —, made once:
 *  it waits for no device, and a frame lived at every display frame makes no promise of its own. */
const DREW_NOTHING = Promise.resolve(false)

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

/** One frame of the loop the session lives without its image (`lives`): the host's prologue — its
 *  world steps, its changes applied —, then the frame's streaming and the programs its next image
 *  binds (`explorer.live`). No image, so no epilogue: the host's `onFrame` follows a drawn frame. */
function liveFrame({ explorer, original }: LoopWiring) {
  original.beforeFrame?.()
  explorer.live()
}

/** The loop's frame unless it is held (`held`): lived without its image while the session does
 *  not draw (`liveFrame`), else drawn where the engine does not hold it (`holds`). */
function loopFrame(
  loop: LoopWiring,
  captures: Captures,
  holds: () => boolean,
  follow?: () => boolean,
) {
  if (held(loop.runtime, captures)) return
  if (lives(loop.runtime)) liveFrame(loop)
  else if (!holds()) drawFrame(loop, follow)
}

/** The loop's frame scheduler on `view`: a frame draws the explorer unless a capture or a family
 *  is on its way, or the engine holds it to measure the display; one the session does not draw is
 *  lived without its image, at every display frame. */
function loopScheduler(loop: LoopWiring, captures: Captures, follow: () => boolean) {
  const { view, runtime, fail, whole } = loop
  // Before its first image, a frame the engine holds to measure the display draws nothing.
  const holds = () => runtime.engine.holdsFrame()
  return createExplorerFrameScheduler({
    request: view.requestAnimationFrame.bind(view),
    cancel: view.cancelAnimationFrame.bind(view),
    render: () => loopFrame(loop, captures, holds, follow),
    // A display frame the engine's frame cap leaves out draws and counts nothing. A frame that
    // would not draw anyway — a capture, a family on its way, one lived without its image — is not
    // the engine's to leave out.
    skip: () => !held(runtime, captures) && !lives(runtime) && runtime.engine.skipsFrame(),
    // A tick that put a paced image on the canvas: the frame drawn after the browser shows it.
    apart: () => !lives(runtime) && runtime.engine.drawsApart(),
    // A frame that drew nothing — a capture's, one lived without its image — waits for no device.
    pending: () => (captures.count || lives(runtime) ? DREW_NOTHING : runtime.pendingFrame()),
    error: fail,
    whole,
    view,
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
  const failures = frameFailures(view, events)
  const captures: Captures = { count: 0 }
  const { fail, whole } = failures
  const loop: LoopWiring = { original, runtime, explorer, view, fail, whole }
  const scheduler = loopScheduler(loop, captures, follow)
  const invalidate = scheduler.invalidate
  const resizing = interactiveResize({ ...loop, scheduler }, follow)
  const abort = () => explorer.dispose()
  ownedControls.push({
    dispose() {
      scheduler.dispose()
      resizing.dispose()
      failures.dispose()
      options.signal?.removeEventListener('abort', abort)
    },
  })
  resizing.watch()
  options.signal?.addEventListener('abort', abort, { once: true })
  options.signal?.throwIfAborted()
  resizing.resize()
  loopFrame(loop, captures, () => false)
  wrapCaptures(explorer, captures, invalidate, !!options.reference)
  invalidate()
  return invalidate
}
