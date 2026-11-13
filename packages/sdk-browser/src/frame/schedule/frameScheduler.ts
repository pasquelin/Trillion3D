import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { reportUncaught, type Reporter } from '../../diagnostic/events/thrown.ts'

/**
 * Frames whose feedback the loop awaits at once: the readback slots the cut alternates between
 * (`DAG_READBACK_SLOTS`), one number. Frame n+1 is encoded while the GPU still runs frame n, so a
 * frame costs max(CPU, GPU) rather than their sum. Two: the CPU of one frame hides behind the GPU of the one before, a third would
 * hide nothing more and only age the input and every feedback by one frame.
 */
const FRAMES_IN_FLIGHT = DAG_READBACK_SLOTS

/** `failure` said by `error`; what the saying throws is its own, reported to `view` as an uncaught
 *  error is (`reportUncaught`), and the loop goes on. */
function say(error: (error: unknown) => void, failure: unknown, view?: Reporter) {
  try {
    error(failure)
  } catch (thrown) {
    reportUncaught("A frame failure's watcher threw; the loop goes on", thrown, view)
  }
}

/**
 * The interactive loop: a frame on every display tick, as long as the page runs it — a hidden
 * page's ticks stop by themselves —, never paused because the image settled, so temporal
 * accumulation and streaming keep refining a still view.
 *
 * A drawn frame asks its feedback (`pending`) as it is submitted when a readback slot is free
 * (`FRAMES_IN_FLIGHT`), so the feedback answers for that frame's GPU work alone; a frame with no
 * slot free draws and asks none. The feedbacks never gate the next draw: they are consumed one after
 * the other in the order they were asked, each once, whatever order they settle in. A frame that
 * throws, or a feedback that fails, is said (`error`) and the loop goes on: the next tick draws
 * again, as a native engine's loop survives one frame's failure — what failed once may not again.
 *
 * One rule paces the ticks themselves: a tick `skip` leaves out — the device still running the
 * images it may hold in flight, or the host's frame cap (`../cadence.ts`) — is no frame: nothing is drawn or asked, and the next tick is asked in
 * its place. Without `skip`, every tick draws.
 */
export function createExplorerFrameScheduler(inputs: {
  request: (callback: FrameRequestCallback) => number
  cancel: (id: number) => void
  render: () => void
  pending: () => Promise<unknown>
  error: (error: unknown) => void
  /** A feedback answered: the frame it was asked by drew whole. */
  whole?: () => void
  skip?: () => boolean
  /** Where what `error` throws is reported: the canvas's window. */
  view?: Reporter
}) {
  let frame: number | undefined,
    disposed = false,
    /** Feedbacks asked and not consumed yet. */
    inFlight = 0,
    /** Where the feedbacks are consumed, in the order they were asked. */
    consumed: Promise<void> = Promise.resolve()
  const schedule = () => {
    if (disposed || frame !== undefined) return
    frame = inputs.request(draw)
  }
  const told = (error: unknown) => void (disposed || say(inputs.error, error, inputs.view))
  const answered = () => {
    inFlight--
    inputs.whole?.()
  }
  const failed = (error: unknown) => {
    inFlight--
    told(error)
  }
  const ask = () => {
    inFlight++
    const answer = inputs.pending()
    // Handled now, consumed behind the feedbacks asked before it: a failure is said in turn too.
    answer.catch(() => {})
    consumed = consumed.then(() => answer.then(answered, failed))
  }
  function draw() {
    frame = undefined
    if (disposed) return
    try {
      // A tick left out draws nothing; the next one is asked all the same.
      if (!inputs.skip?.()) {
        inputs.render()
        if (inFlight < FRAMES_IN_FLIGHT) ask()
      }
    } catch (error) {
      told(error)
    }
    schedule()
  }
  function dispose() {
    disposed = true
    if (frame !== undefined) inputs.cancel(frame)
    frame = undefined
  }
  return {
    /** Asks a frame now, where none is asked yet: the loop's first, or one after the host changed
     *  something between ticks. */
    invalidate: schedule,
    dispose,
  }
}
