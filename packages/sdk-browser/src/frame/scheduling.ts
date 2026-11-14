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

/** The tick a frame is drawn for in a task after the browser's rendering update (`drawnFor`), ms;
 *  NaN while none is: a typed slot, so a frame's read boxes no number. */
const drawnTick = new Float64Array([Number.NaN])

/** `draw` run for the display frame that began at `at`, whatever task runs it: the loop's frame
 *  drawn after the rendering update that followed its tick (`schedule/frameScheduler.ts`) has its
 *  tick's time (`frameStart`), never the task's. The platform keeps the document timeline's time
 *  from one rendering update to the next; a browser that moves it on in a later task moves no
 *  frame's time: the world steps on its ticks alone. */
export function drawnFor(at: number, draw: () => void) {
  drawnTick[0] = at
  try {
    draw()
  } finally {
    drawnTick[0] = Number.NaN
  }
}

/** When the current display frame began, ms: the timestamp `requestAnimationFrame` hands its
 *  callbacks, which the document timeline holds for the whole frame, so work done before the read
 *  does not shift it — the tick's, for a frame drawn after the rendering update (`drawnFor`); the
 *  CPU clock where there is no document. */
export function frameStart(): number {
  const drawn = drawnTick[0]
  if (drawn === drawn) return drawn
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
  if (drawnTick[0] === drawnTick[0]) {
    into[0] = drawnTick[0]
    return
  }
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

/** 1 while the loop draws its frame (`drawsLoopFrame`), else 0: a typed slot, as `drawnTick`. */
const looping = new Uint8Array(1)

/** `draw` run as the loop's frame (`schedule/frameScheduler.ts`), in its tick's callback or in the
 *  task after that tick's rendering update: its work dated from its tick (`loopTickInto`). */
export function drawsLoopFrame(draw: () => void) {
  looping[0] = 1
  try {
    draw()
  } finally {
    looping[0] = 0
  }
}

/** The tick the loop's frame drawing now was given for (`frameStart`), ms, in `into[0]`: its work
 *  waits from that tick — the page's callbacks before its own, and the rendering update where it is
 *  drawn after it — before it begins. NaN for a frame drawn outside the loop, whose clock's frame
 *  time may be long past (a browser holds it from one rendering update to the next): its work
 *  waits for nothing. */
export function loopTickInto(into: Float64Array) {
  if (looping[0] === 1) frameStartInto(into)
  else into[0] = Number.NaN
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
 *  `ms`; `stop()` cancels it. A host process never waits on it. */
export function holdIdle(ms = HOLD_IDLE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    restart(onIdle: () => void) {
      clearTimeout(timer)
      timer = later(onIdle, ms)
    },
    stop: () => clearTimeout(timer),
  }
}

/**
 * Yields to the event loop — not only to the microtask queue: a `MessageChannel` is a real task,
 * without the four-millisecond ceiling a nested `setTimeout` eventually suffers, and it runs in a
 * hidden tab, where no animation frame ever comes.
 */
export const yieldToEventLoop = () =>
  new Promise<void>((done) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => {
      channel.port1.close()
      done()
    }
    channel.port2.postMessage(0)
  })

/**
 * A task posted again and again (`post`), `run` once each, in a real task of its own after the one
 * that posts it: posted from an animation frame callback, after the browser's rendering update
 * that follows the callbacks — the canvas's current texture handed to the display there —, as a
 * rule before the next frame's callbacks, which no platform promises (`schedule/frameScheduler.ts`
 * draws a frame still owed first). A `MessageChannel`, for `yieldToEventLoop`'s reasons; not a
 * timer, which a browser aligns, throttles and runs behind the rendering tasks it favours, so the
 * frame it carries would slip past the next tick. One channel and `run` made once: a post makes
 * nothing of the page's. It never holds a Node process open; `close` ends it.
 */
export function postedTask(run: () => void) {
  const channel = new MessageChannel(),
    { port1, port2 } = channel
  port1.onmessage = run
  const node: { unref?: () => void } = Object(port1)
  node.unref?.()
  return { post: () => port2.postMessage(0), close: () => port1.close() }
}
