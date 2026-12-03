import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import { followSignal } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'

/**
 * How long a request may bring nothing — no answer to it, then no byte of its body — before it is
 * given up. A slow read is never cut: a byte that lands in a wait gives the request another.
 */
export const HTTP_ACTIVITY_TIMEOUT_MS = 30_000

/** What a request's watch follows: the answers and chunks landed, how its body fails once one is
 *  watched, its end; and its wait in the clock's queue — when it ends, the count it began at, and
 *  what its end does (`quiet`). */
type Watch = {
  landed: number
  failBody: (reason: unknown) => void
  end(): void
  due: number
  seen: number
  quiet(): void
}

/**
 * THE ONE CLOCK OF EVERY WATCH: the watches waiting, in the order their waits end — each is
 * `HTTP_ACTIVITY_TIMEOUT_MS` long, so the order they began in —, and one platform wait at most,
 * for the first (`wakeAt`, `Infinity` for none). A wait begun later never ends before it, so a
 * watch's end leaves it be: it wakes the clock, finds the next first not due, and is armed for
 * it. No timer is a request's, and none is the page's script timer: thirty thousand reads arm the
 * one wait (`failures.test.ts`), and a watch ended is out of the queue, nothing left naming it.
 */
const waiting = new Set<Watch>()
let wakeAt = Infinity

/** The platform wait for the first watch waiting, unless one runs already — no later than its. */
function arm() {
  if (wakeAt < Infinity) return
  const first = waiting.values().next().value
  if (!first) return
  const at = (wakeAt = first.due)
  const timeout = AbortSignal.timeout(Math.max(0, Math.ceil(at - cpuNow())))
  timeout.addEventListener('abort', () => wake(at), { once: true })
}

/** The wait armed for `at` over: each watch due by then, in order, ends its wait — given up, or
 *  waiting anew behind the others where a byte came in it —, then the next first is armed for,
 *  whatever a watch's end threw: a clock left armed for a wait over would wake no more. */
function wake(at: number) {
  const reached = Math.max(cpuNow(), at)
  try {
    for (const watch of waiting) {
      if (watch.due > reached) break
      watch.quiet()
    }
  } finally {
    wakeAt = Infinity
    arm()
  }
}

/** `watch` waits anew, last in the queue: its wait ends `HTTP_ACTIVITY_TIMEOUT_MS` from now. */
function wait(watch: Watch) {
  watch.seen = watch.landed
  watch.due = cpuNow() + HTTP_ACTIVITY_TIMEOUT_MS
  waiting.add(watch)
  arm()
}

/**
 * THE WATCH OF ONE REQUEST (`checked`): its signal follows the caller's and aborts once a whole
 * wait of `HTTP_ACTIVITY_TIMEOUT_MS` brought nothing, with a `TimeoutError` that says so — its
 * body, once watched, fails with it, whatever the fetch under it does with its signal. Its waits
 * are the clock's (`waiting`), begun again as a wait ends with a byte come in it, and its end
 * takes it out: nothing holds the watch, its body and its request once it is over; a byte costs
 * one count. A request given up fails as the network does, a cause that may pass, a server that
 * answers nothing and one that stops in the middle of a body alike: `checked` asks it again, its
 * body taken up where it stopped, and the streamer's failure policy (`../streaming/failures.ts`)
 * waits it out and asks again past that — never refused for it, never waited on without end.
 */
export function watchActivity(caller: AbortSignal | undefined) {
  const stop = new AbortController()
  const leave = followSignal(stop, caller)
  const watch: Watch = {
    ...{ landed: 0, failBody: nothing, due: 0, seen: 0 },
    end() {
      watch.failBody = nothing
      leave()
      waiting.delete(watch)
    },
    quiet() {
      waiting.delete(watch)
      if (watch.landed !== watch.seen) return wait(watch)
      const reason = new DOMException(
        `No byte came for ${HTTP_ACTIVITY_TIMEOUT_MS / 1000} s`,
        'TimeoutError',
      )
      const fail = watch.failBody
      watch.end()
      stop.abort(reason)
      fail(reason)
    },
  }
  wait(watch)
  return {
    signal: stop.signal,
    /** The watch is over: the request failed, or its answer is let go unread. */
    end: watch.end,
    /** `response`, its body watched (`watchedBody`). */
    body: (response: Response) => watchedBody(response, watch),
  }
}
/** The watch of one request (`watchActivity`). */
export type RequestWatch = ReturnType<typeof watchActivity>

/** A refused answer's body let go at once, not left to hold its connection until collected. */
export const letGo = (response: Response) => void response.body?.cancel().catch(() => {})

/** `response`, its body watched by `watch`: each chunk that lands gives it another wait; its end,
 *  its failure or its reader letting it go ends the watch. */
function watchedBody(response: Response, watch: Watch) {
  if (!response.body) return (watch.end(), response)
  watch.landed++ // its answer, as a byte
  const reader = response.body.getReader()
  const watched = new ReadableStream<Uint8Array>({
    start(controller) {
      watch.failBody = (reason) => {
        controller.error(reason)
        reader.cancel(reason).catch(() => {})
      }
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) return (watch.end(), controller.close())
        watch.landed++
        controller.enqueue(value)
      } catch (error) {
        watch.end()
        throw error
      }
    },
    cancel(reason) {
      watch.end()
      return reader.cancel(reason)
    },
  })
  const { status, statusText, headers } = response
  return new Response(watched, { status, statusText, headers })
}
