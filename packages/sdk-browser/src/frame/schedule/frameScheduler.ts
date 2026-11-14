import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { reportUncaught, type Reporter } from '../../diagnostic/events/thrown.ts'
import { drawnFor, drawsLoopFrame, postedTask } from '../scheduling.ts'

/**
 * Frames whose feedback the loop asks at once: the readback slots the cut alternates between
 * (`DAG_READBACK_SLOTS`), one number. Frame n+1 is encoded while the GPU still runs frame n, so a
 * frame costs max(CPU, GPU) rather than their sum. Two: the CPU of one frame hides behind the GPU
 * of the one before. The loop may begin a third or a fourth while answers are on their way
 * (`../loop/deviceAccount.ts` `saturated`): those ask no feedback.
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

/** What the interactive loop is run with (`createExplorerFrameScheduler`). */
interface ExplorerFrameInputs {
  request: (callback: FrameRequestCallback) => number
  cancel: (id: number) => void
  /** Draws the loop's frame, `afterUpdate` where it is drawn after the tick's rendering update. */
  render: (afterUpdate: boolean) => void
  pending: () => Promise<unknown>
  error: (error: unknown) => void
  /** A feedback answered: the frame it was asked by drew whole. */
  whole?: () => void
  skip?: () => boolean
  /** Where what `error` throws is reported: the canvas's window. */
  view?: Reporter
  /** Whether the frame of the tick that began puts no image on the canvas itself, its image going
   *  there at a later tick's slot: drawn after the rendering update. */
  later?: () => boolean
}

/** The loop's feedbacks (`pending`), consumed one after the other in the order they were asked,
 *  each once, whatever order they settle in: an answer says its frame drew whole (`whole`), a
 *  failure is `told`. Returns what asks one, where a readback slot is free (`FRAMES_IN_FLIGHT`). */
function feedbackQueue(inputs: ExplorerFrameInputs, told: (error: unknown) => void) {
  /** Feedbacks asked and not consumed yet. */
  let inFlight = 0,
    /** Where the feedbacks are consumed, in the order they were asked. */
    consumed: Promise<void> = Promise.resolve()
  const answered = () => {
    inFlight--
    inputs.whole?.()
  }
  const failed = (error: unknown) => {
    inFlight--
    told(error)
  }
  return () => {
    if (inFlight >= FRAMES_IN_FLIGHT) return
    inFlight++
    const answer = inputs.pending()
    // Handled now, consumed behind the feedbacks asked before it: a failure is said in turn too.
    answer.catch(() => {})
    consumed = consumed.then(() => answer.then(answered, failed))
  }
}

/** The frame owed after its tick's rendering update (`owed`, NaN while none is) drawn by `draw`, at
 *  its tick's time; none, none. */
function drawOwedFrame(owed: Float64Array, draw: () => void) {
  const at = owed[0]
  if (at !== at) return
  owed[0] = Number.NaN
  drawnFor(at, draw)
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
 * images it may hold in flight, or the host's frame cap (`../cadence.ts`) — is no frame: nothing is
 * drawn or asked, and the next tick is asked in its place. Without `skip`, every tick draws.
 *
 * A frame whose image goes on the canvas at a later tick's slot (`later`, `../loop/slot.ts`) is
 * drawn in a task of its own right after the browser's rendering update that follows the tick
 * (`postedTask`), at its tick's time (`drawnFor`): the canvas's current texture is handed to the
 * display in that update, so the image the tick put on it is handed before the frame's script
 * runs, never once that script ends — past the next vsync for a script longer than the rest of the
 * refresh, the image then shown a refresh late and the one after it never seen. A frame whose image
 * goes on the canvas with it is drawn in its tick, that image handed in its update. A tick whose
 * frame is still owed draws it first: no frame is drawn over another's tick.
 */
export function createExplorerFrameScheduler(inputs: ExplorerFrameInputs) {
  let frame: number | undefined,
    disposed = false
  /** The tick whose frame is drawn after its rendering update, ms; NaN while none is owed. */
  const owed = new Float64Array([Number.NaN])
  const schedule = () => {
    if (disposed || frame !== undefined) return
    frame = inputs.request(draw)
  }
  const told = (error: unknown) => void (disposed || say(inputs.error, error, inputs.view))
  const ask = feedbackQueue(inputs, told)
  const renderInTick = () => inputs.render(false)
  const renderAfterUpdate = () => inputs.render(true)
  /** A frame drawn as the loop's (`drawsLoopFrame`), its feedback asked where a slot is free. */
  const drawFrame = (afterUpdate: boolean) => {
    drawsLoopFrame(afterUpdate ? renderAfterUpdate : renderInTick)
    ask()
  }
  const drawAfterUpdate = () => drawFrame(true)
  /** The frame owed after its tick's rendering update drawn (`drawOwedFrame`). */
  const drawOwed = () => drawOwedFrame(owed, drawAfterUpdate)
  const afterUpdate = postedTask(() => {
    if (disposed) return
    try {
      drawOwed()
    } catch (error) {
      told(error)
    }
  })
  function draw(time: number) {
    frame = undefined
    if (disposed) return
    try {
      drawOwed()
      // A tick left out draws nothing; the next one is asked all the same.
      if (!inputs.skip?.()) {
        if (inputs.later?.()) {
          owed[0] = time
          afterUpdate.post()
        } else drawFrame(false)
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
    afterUpdate.close()
  }
  return {
    /** Asks a frame now, where none is asked yet: the loop's first, or one after the host changed
     *  something between ticks. */
    invalidate: schedule,
    dispose,
  }
}
