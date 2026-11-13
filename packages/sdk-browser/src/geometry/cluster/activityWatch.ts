import { followSignal } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/**
 * How long a request may bring nothing — no answer to it, then no byte of its body — before it is
 * given up: Unreal's `HttpConnectionTimeout` and `HttpActivityTimeout` (`BaseEngine.ini`, 30 s
 * each). A slow read is never cut: a byte that lands in a wait gives the request another.
 */
const HTTP_ACTIVITY_TIMEOUT_MS = 30_000

/** What a request's watch follows: the answers and chunks landed, how its body fails once one is
 *  watched, and its end. */
type Watch = {
  landed: number
  failBody: (reason: unknown) => void
  end(): void
}

const failsNothing = () => {}

/**
 * THE WATCH OF ONE REQUEST (`checked`): its signal follows the caller's and aborts once a whole
 * wait of `HTTP_ACTIVITY_TIMEOUT_MS` brought nothing, with a `TimeoutError` that says so — its
 * body, once watched, fails with it, whatever the fetch under it does with its signal. The waits
 * are the platform's (`AbortSignal.timeout`), no script timer per request, and a byte costs one
 * count. A request given up fails as the network does, so the caller's retries and the
 * streamer's failure policy (`../streaming/failures.ts`) take it from there: a page that cannot
 * arrive is refused by name, never waited for without end, a server that answers nothing and one
 * that stops in the middle of a body alike.
 */
export function watchActivity(caller: AbortSignal | undefined) {
  const stop = new AbortController()
  const leave = followSignal(stop, caller)
  // Its end takes its wait's listener off, so no wait is heard once it is over: the platform holds
  // a wait until it runs out, and the listener would hold the watch, its body and its request as
  // long. Each wait has its own: a long body's waits pile nothing onto one signal.
  let armed: AbortController | undefined
  const watch: Watch = {
    ...{ landed: 0, failBody: failsNothing },
    end() {
      watch.failBody = failsNothing
      leave()
      armed?.abort(ABANDONED)
    },
  }
  const wait = () => {
    const seen = watch.landed
    const quiet = () => {
      if (watch.landed !== seen) return wait()
      const reason = new DOMException(
        `No byte came for ${HTTP_ACTIVITY_TIMEOUT_MS / 1000} s`,
        'TimeoutError',
      )
      const fail = watch.failBody
      watch.end()
      stop.abort(reason)
      fail(reason)
    }
    armed = new AbortController()
    AbortSignal.timeout(HTTP_ACTIVITY_TIMEOUT_MS).addEventListener('abort', quiet, {
      once: true,
      signal: armed.signal,
    })
  }
  wait()
  return {
    signal: stop.signal,
    /** The watch is over: the request failed, or its answer is let go unread. */
    end: watch.end,
    /** `response`, its body watched (`watchedBody`). */
    body: (response: Response) => watchedBody(response, watch),
  }
}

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
