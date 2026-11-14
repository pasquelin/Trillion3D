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

/** Tasks run each in a task of its own, after the one that posts them and the browser's rendering
 *  update it ends in: a message to a port of its own, the channel made at the first and closed by
 *  `close`. One task at a time: the newest posted. */
function taskPoster() {
  let channel: MessageChannel | undefined, task: (() => void) | undefined
  const run = () => {
    const posted = task
    task = undefined
    posted?.()
  }
  return {
    post(posted: () => void) {
      task = posted
      if (!channel) {
        channel = new MessageChannel()
        channel.port1.onmessage = run
      }
      channel.port2.postMessage(undefined)
    },
    close() {
      channel?.port1.close()
      channel?.port2.close()
      channel = task = undefined
    },
  }
}

/** What the scheduler is given: see `createExplorerFrameScheduler`. */
type SchedulerInputs = {
  request: (callback: FrameRequestCallback) => number
  cancel: (id: number) => void
  render: () => void
  /** The drawn frame's feedback; none for a frame that waits on no device — a capture's, one lived
   *  without its image —, answered in its turn without a promise. */
  pending: () => Promise<unknown> | undefined
  error: (error: unknown) => void
  /** A feedback answered: the frame it was asked by drew whole. */
  whole?: () => void
  skip?: () => boolean
  /** Whether the tick's frame is drawn in a task of its own, after the tick (`post`). */
  apart?: () => boolean
  post?: (task: () => void) => void
  /** Where what `error` throws is reported: the canvas's window. */
  view?: Reporter
}

/**
 * The interactive loop: a frame on every display tick, as long as the page runs it — a hidden
 * page's ticks stop by themselves —, never paused because the image settled, so temporal
 * accumulation and streaming keep refining a still view.
 *
 * A drawn frame asks its feedback (`pending`) as it is submitted when a readback slot is free
 * (`FRAMES_IN_FLIGHT`), so the feedback answers for that frame's GPU work alone; a frame with no
 * slot free draws and asks none; one that waits on no device (`pending` none) is answered in its
 * turn, at once behind none, and makes nothing. The feedbacks never gate the next draw: they are
 * consumed one after the other in the order they were asked, each once, whatever order they settle
 * in. A frame that throws, or a feedback that fails, is said (`error`) and the loop goes on: the
 * next tick draws again, as a native engine's loop survives one frame's failure — what failed once
 * may not again.
 *
 * One rule paces the ticks themselves: a tick `skip` leaves out — the device still running the
 * images it may hold in flight, or the host's frame cap (`../cadence.ts`) — is no frame: nothing is drawn or asked, and the next tick is asked in
 * its place. Without `skip`, every tick draws.
 *
 * A tick that put an image on the canvas (`apart`) draws its frame in a task of its own, `post`ed —
 * a message to a port of the scheduler's own by default, run once the browser's rendering update
 * after the tick's callback has shown that image: a frame's script in the callback would hold the
 * image till it ends. A frame so left that has not run when the next tick comes is drawn first.
 */
export function createExplorerFrameScheduler(inputs: SchedulerInputs) {
  let frame: number | undefined,
    disposed = false
  const schedule = () => {
    if (disposed || frame !== undefined) return
    frame = inputs.request(draw)
  }
  const told = (error: unknown) => void (disposed || say(inputs.error, error, inputs.view))
  const feedback = feedbackQueue(inputs, told),
    apart = framesApart(inputs.post)
  /** The frame drawn, its feedback asked where a slot is free. */
  function drawn() {
    if (disposed) return
    try {
      inputs.render()
      feedback.ask()
    } catch (error) {
      told(error)
    }
  }
  function draw() {
    frame = undefined
    if (disposed) return
    apart.drawLeft()
    try {
      // A tick left out draws nothing; the next one is asked all the same.
      if (!inputs.skip?.()) {
        if (inputs.apart?.()) apart.leave(drawn)
        else drawn()
      }
    } catch (error) {
      told(error)
    }
    schedule()
  }
  function dispose() {
    disposed = true
    apart.close()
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

/** A feedback asked, in its slot of the queue: whether it settled, and how — `failure` once it
 *  failed. */
type Asked = { settled: boolean; failed: boolean; failure: unknown }

/** The feedbacks of the frames drawn (`pending`), asked while fewer than `FRAMES_IN_FLIGHT` are, and
 *  consumed in the order they were asked, each once, a failure `told` in turn. Each slot of the
 *  ring holds its own settling callbacks, made once: a feedback asked hands them to its answer, which
 *  is handled at once — a failure said in turn too —, and a frame that waits on no device settles
 *  its slot in place, nothing made. */
function feedbackQueue(inputs: SchedulerInputs, told: (error: unknown) => void) {
  let first = 0,
    count = 0
  /** The oldest feedbacks settled consumed, up to the first that is not. */
  const consume = () => {
    while (count) {
      const own = slots[first].own
      if (!own.settled) return
      const { failed, failure } = own
      own.settled = own.failed = false
      own.failure = undefined
      first = (first + 1) % FRAMES_IN_FLIGHT
      count--
      if (failed) told(failure)
      else inputs.whole?.()
    }
  }
  const slots = Array.from({ length: FRAMES_IN_FLIGHT }, () => {
    const own: Asked = { settled: false, failed: false, failure: undefined }
    const settle = (failed: boolean, failure: unknown) => {
      own.settled = true
      own.failed = failed
      own.failure = failure
      consume()
    }
    return {
      own,
      answered: () => settle(false, undefined),
      failed: (error: unknown) => settle(true, error),
    }
  })
  return {
    ask() {
      if (count >= FRAMES_IN_FLIGHT) return
      // Asked before its slot is taken: a `pending` that throws takes none.
      const answer = inputs.pending()
      const slot = slots[(first + count++) % FRAMES_IN_FLIGHT]
      if (answer) answer.then(slot.answered, slot.failed)
      else slot.answered()
    },
  }
}

/** The frames of the ticks that put an image on the canvas, each drawn in a task of its own (`post`,
 *  a port of its own by default, `taskPoster`): `leave` leaves one for it, `drawLeft` draws one left
 *  that has not run yet — the next tick draws it first —, `close` lets the port go. */
function framesApart(post: ((task: () => void) => void) | undefined) {
  const poster = post ? undefined : taskPoster(),
    send = post ?? poster!.post
  let left: (() => void) | undefined
  const drawLeft = () => {
    const draw = left
    left = undefined
    draw?.()
  }
  return {
    leave(draw: () => void) {
      left = draw
      send(drawLeft)
    },
    drawLeft,
    close() {
      left = undefined
      poster?.close()
    },
  }
}
