import { cpuNow } from '../diagnostic/time/stopwatch.ts'

/** The next display frame's timestamp (`requestAnimationFrame`), ms: the one frame wait of the
 *  engine. `signal` aborting first rejects with its reason and cancels the request. */
export function nextFrame(signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => {
      cancelAnimationFrame(id)
      reject(signal!.reason)
    }
    const id = requestAnimationFrame((time) => {
      signal?.removeEventListener('abort', abort)
      resolve(time)
    })
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/** When the current display frame began, ms: the timestamp `requestAnimationFrame` hands its
 *  callbacks, which the document timeline holds for the whole frame, so work done before the read
 *  does not shift it; the CPU clock where there is no document. */
export function frameStart(): number {
  const time = globalThis.document?.timeline?.currentTime
  return typeof time === 'number' ? time : cpuNow()
}

/** `frameStart` written in `into[0]`, for a reader run every frame: a number a call returns is
 *  boxed wherever the optimiser does not inline the call, one in a typed slot is not
 *  (`docs/engine/rules-across-files.md`, "No garbage in a frame"). The timestamp goes to the slot
 *  as it is read, never first held in a value that may be `undefined` too, which boxes it.
 *  `frameStart` stays apart for the readers that keep the number or hand it on: the box a browser
 *  makes of the timestamp passes through it as it is. */
export function frameStartInto(into: Float64Array) {
  const timeline = globalThis.document?.timeline
  if (timeline) {
    const time = timeline.currentTime
    if (typeof time === 'number') {
      into[0] = time
      return
    }
  }
  into[0] = cpuNow()
}

/** A timer that never holds a Node process open on its own; a browser has no such notion. */
export function later(report: () => void, delayMs: number) {
  const timer = setTimeout(report, delayMs)
  const node: { unref?: () => void } = Object(timer)
  node.unref?.()
  return timer
}

/** How long a hold keeps what no use took: a burst of uses (an A/B proof, rounds until a cut
 *  lands) shares one; a use now and then holds nothing between. Every idle hold's time. */
const HOLD_IDLE_MS = 1000

/** THE idle timer of every hold: `restart(onIdle)` runs `onIdle` once nothing restarted it for
 *  `ms` — `delayMs`, the time left of a hold its owner stamps (`../geometry/pages/workerLatch.ts`)
 *  —; `stop()` cancels it. A host process never waits on it. */
export function holdIdle(ms = HOLD_IDLE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    restart(onIdle: () => void, delayMs = ms) {
      clearTimeout(timer)
      timer = later(onIdle, delayMs)
    },
    stop: () => clearTimeout(timer),
  }
}

/**
 * `run` posted in a task of its own: a message to a port of its own, the channel made at the first
 * post and closed by `close`. A real task, run after the one that posts it and the browser's
 * rendering update it ends in — without the four-millisecond ceiling a nested `setTimeout`
 * eventually suffers, and in a hidden tab, where no animation frame ever comes. Each post runs
 * `run` once; nothing is made past the first. Closed, a post on its way runs nothing: its port
 * hears no message from then on — a port closed still hands the one already queued to its
 * listener, which a scheduler disposed between its post and its task would draw.
 */
export function taskPoster(run: () => void) {
  let channel: MessageChannel | undefined
  return {
    post() {
      if (!channel) {
        channel = new MessageChannel()
        channel.port1.onmessage = run
      }
      channel.port2.postMessage(undefined)
    },
    close() {
      if (!channel) return
      channel.port1.onmessage = null
      channel.port1.close()
      channel.port2.close()
      channel = undefined
    },
  }
}

/** Yields to the event loop — not only to the microtask queue: a task of its own (`taskPoster`). */
export const yieldToEventLoop = () =>
  new Promise<void>((done) => {
    const poster = taskPoster(() => {
      poster.close()
      done()
    })
    poster.post()
  })

/** The milliseconds of a task one slice of work drawn off the frame takes at most
 *  (`runInSlices`): the frame's work goes on. */
const SLICE_MS = 1

/** What `steps` return, run to their end at once: where no frame waits on them. */
export function atOnce<T>(steps: Iterator<unknown, T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** Runs `steps` to their end across tasks, a task given back each `SLICE_MS`
 *  (`yieldToEventLoop`): work drawn off the frame — a reverb's tail, a vehicle's loops —, each
 *  step a small bounded piece of it, so no frame waits on the whole. A port of its own each slice,
 *  never one port for the whole run: a port whose listener posts to itself is drained in the one
 *  task by a host that empties a port's queue before any other (Node hands up to 1,000 of its
 *  messages in a row), so the run would give nothing back. */
export async function runInSlices(steps: Iterator<unknown>) {
  let start = cpuNow()
  while (!steps.next().done)
    if (cpuNow() - start >= SLICE_MS) {
      await yieldToEventLoop()
      start = cpuNow()
    }
}
