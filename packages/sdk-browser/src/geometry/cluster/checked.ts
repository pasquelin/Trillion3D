/**
 * The engine's one HTTP loader (`checked`) and its one read policy: what may pass is asked again,
 * the request and its body alike, after a full-jitter wait (`readBackoff.ts`), every request
 * behind the connectivity gate (`connectivity.ts`); what would fail again is refused at once; one
 * refusal code, `RESOURCE_HTTP_ERROR`, naming the address, abort through the caller's signal. A
 * folder held in memory (`../streaming/heldFolders.ts`) is read through it, as a server's, with no
 * request. It imports nothing that touches the page, so a worker loads it alone.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { RETRY_AFTER_CAP_MS } from './retryCap.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { watchActivity } from './activityWatch.ts'
import { heldFolders } from '../streaming/heldFolders.ts'
import { link } from './connectivity.ts'
import { QUICK_TRIES, quickWait } from './readBackoff.ts'

/** The statuses of a refusal that may pass, besides every 5xx: a timeout (408), too early (425),
 *  a rate limit (429). */
const PASSING = new Set([408, 425, 429])
/** Whether a failure of HTTP `status` may pass — the network (`null`: an error, a timeout of the
 *  activity watch, a body cut on its way), `PASSING`, a 5xx —; any other 4xx would meet it again. */
const transient = (status: number | null) => status === null || status >= 500 || PASSING.has(status)
/** The ms `response`'s `Retry-After` asks to wait (seconds or an HTTP date), capped, 0 for none. */
const retryAfter = (response: Response) => {
  const value = response.headers.get('retry-after') ?? ''
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return ms > 0 ? Math.min(ms, RETRY_AFTER_CAP_MS) : 0
}
/** Waits `ms`, or rejects with the reason of `signal` once it aborts, its timer cleared: the one
 *  abortable wait (`waited`). */
export const pause = (ms: number, signal?: AbortSignal) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const elapsed = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))
  return waited(elapsed, signal, () => clearTimeout(timer))
}
/** The HTTP status `error` was refused with (`checked`), `null` for none: the network, or an
 *  error of another kind — one whose details carry the status of an answer taken (a JSON that
 *  does not parse) is no refusal. */
export const refusedStatus = (error: unknown) => {
  const refused = error instanceof EngineError && error.code === 'RESOURCE_HTTP_ERROR'
  const status = refused ? error.details.status : null
  return typeof status === 'number' ? status : null
}
/** Whether the read that failed with `error` is worth asking again (`transient`): a 4xx that
 *  would fail again is not; an error of another kind is. */
export const retriableError = (error: unknown) => transient(refusedStatus(error))
/** Whether `error` is `checked`'s refusal for a cause that may pass — the network, a timeout, a
 *  rate limit, a server error —, its quick tries spent: never a reason to give a read up for good. */
export const transientError = (error: unknown) =>
  error instanceof EngineError && error.code === 'RESOURCE_HTTP_ERROR' && retriableError(error)
/** A refused answer's body let go at once, not left to hold its connection until collected. */
export const letGo = (response: Response) => void response.body?.cancel().catch(() => {})
/** What an optional file's absence answers: a 404, or the 403 of a store that hides what it lacks. */
const ABSENT = new Set([403, 404])

/** One read: its address and origin, its caller's signal, what goes with every request, its
 *  failures in a row — its requests and its body's cuts alike. */
type Read = {
  url: string
  origin: string
  signal: AbortSignal | undefined
  request: Pick<RequestInit, 'headers' | 'priority'>
  failures: number
}
type Watch = ReturnType<typeof watchActivity>
/** One request of a read: its answer and the watch on it, or what it failed by and whether it was
 *  its gate's probe. */
type Asked =
  { response: Response; watch: Watch } | { response?: undefined; cause: unknown; probe: boolean }

/** The origin of `url`, its connectivity gate's (`link`); none for an address with none. */
function originOf(url: string) {
  try {
    return new URL(url, globalThis.location?.href).origin
  } catch {
    return ''
  }
}

/** `read`'s refusal: the answer it got, or the cause it failed by, with no status — and whether
 *  the network was up as its origin saw it (`linkUp`, `link.up`). */
function refusal(read: Read, response?: Response, cause?: unknown) {
  const { url, failures } = read
  if (!response) {
    const tries = failures === 1 ? 'one request' : `${failures} requests`
    return new EngineError('RESOURCE_HTTP_ERROR', `${url}: ${String(cause)} (${tries})`, {
      ...{ url, status: null, contentType: null, linkUp: link.up(read.origin) },
    })
  }
  const contentType = response.headers.get('content-type'),
    wait = retryAfter(response)
  // The wait the server asked, capped, for a caller that asks again on its own terms.
  return new EngineError(
    'RESOURCE_HTTP_ERROR',
    `${url}: HTTP ${response.status}, type ${contentType ?? 'absent'}`,
    { url, status: response.status, contentType, ...(wait > 0 && { retryAfter: wait }) },
  )
}

/** One request of `read`, with `headers`, behind its origin's gate but for a folder held in memory,
 *  told to the gate; an aborted signal rejects with its reason, its probe let go. */
async function requested(read: Read, headers = read.request.headers): Promise<Asked> {
  const { url, origin, signal, request } = read
  signal?.throwIfAborted()
  const held = heldFolders.answer(url, headers)
  if (held) return { response: held, watch: watchActivity(signal) }
  const gate = link.ready(origin, read, signal)
  if (gate && (await gate))
    return { cause: `cannot reach ${origin}: network or CORS`, probe: false }
  if (signal?.aborted) throw (link.dropped(origin, read), signal.reason)
  const watch = watchActivity(signal)
  try {
    const response = await fetch(url, { ...request, headers, signal: watch.signal })
    link.answered(origin)
    return { response, watch }
  } catch (cause) {
    watch.end()
    if (signal?.aborted) throw (link.dropped(origin, read), signal.reason)
    return { cause, probe: link.failed(origin, read) }
  }
}

/** The failure of `read` that may pass, `response` or `cause`, counted: refused once its quick
 *  tries are spent, else waited out (`quickWait`, above the server's `Retry-After`). */
async function failedOnce(read: Read, response?: Response, cause?: unknown) {
  if (++read.failures >= QUICK_TRIES) throw refusal(read, response, cause)
  await pause(quickWait(read.failures, response ? retryAfter(response) : 0), read.signal)
}

/** `read`'s first answer another request would not change, asked with `headers`: asked again while
 *  it fails in a way that may pass (`transient`), refused once its quick tries are spent. A probe's
 *  failure is its gate's: no try of its read, which waits on the gate again. */
async function answered(read: Read, headers?: HeadersInit) {
  for (;;) {
    const asked = await requested(read, headers)
    if (!asked.response) {
      if (!asked.probe) await failedOnce(read, undefined, asked.cause)
      continue
    }
    const { response, watch } = asked
    if (!transient(response.status)) return asked
    letGo(response)
    watch.end()
    await failedOnce(read, response)
  }
}

/** Where `response` lies in its file: its range's first and last byte (`Content-Range`), from 0 to
 *  the end for a whole file. */
function spanOf(response: Response) {
  const range = /^bytes (\d+)-(\d+)\//.exec(response.headers.get('content-range') ?? '')
  return range ? [Number(range[1]), Number(range[2])] : [0, NaN]
}
/** What names `response`'s version of its file: a strong ETag, else its Last-Modified. */
function versionOf(response: Response) {
  const tag = response.headers.get('etag')
  return tag && !tag.startsWith('W/') ? tag : response.headers.get('last-modified')
}
/** A resumed read whose file changed, or cannot be shown the same, after bytes were given. */
const CHANGED = 'the file changed while it was read'

/** The reader of `response`'s body, watched (`watchActivity`); none for no body. */
const readerOf = (response: Response, watch: Watch) => watch.body(response).body?.getReader()

/**
 * The request that takes `first`'s read up again once `given` of its bytes were given: its rest
 * alone, by a Range from where it stopped and an `If-Range` on its version, or, nothing given yet,
 * the read anew; and whether `again`, its answer, is that rest — a 206 from that byte, or the same
 * answer anew. No version to show it the same, bytes given: it cannot be taken up (`CHANGED`).
 */
function resumeOf(read: Read, first: Response, given: number) {
  const [from, to] = spanOf(first),
    version = versionOf(first)
  if (!given) {
    const same = (again: Response) => again.status === first.status && spanOf(again)[0] === from
    return { headers: read.request.headers, same }
  }
  if (!version) throw refusal(read, undefined, CHANGED)
  const headers = Object.fromEntries(new Headers(read.request.headers))
  headers.range = `bytes=${from + given}-${Number.isNaN(to) ? '' : to}`
  headers['if-range'] = version
  const same = (again: Response) => again.status === 206 && spanOf(again)[0] === from + given
  return { headers, same }
}

/**
 * `first`'s body as one stream that outlives a cut: a body that fails on its way, or ends short of
 * the bytes its range announced, is a failure of its read that may pass, taken up after its wait,
 * its tries shared with its requests' — its rest alone, the same version of the file (`resumeOf`);
 * a file that changed meanwhile fails it, named, a refusal its real status. Its caller's abort
 * fails it with its reason; its cancel lets the read go. Each byte is given once.
 */
function resumable(read: Read, first: Response, watch: Watch) {
  const { status, statusText, headers } = first,
    [from, to] = spanOf(first),
    announced = status === 206 && !Number.isNaN(to) ? to - from + 1 : 0
  let reader = readerOf(first, watch)
  if (!reader) return first
  let given = 0,
    cancelled = false
  const resume = async (cause: unknown) => {
    read.signal?.throwIfAborted()
    link.failed(read.origin, read)
    await failedOnce(read, undefined, cause)
    if (cancelled) return
    const rest = resumeOf(read, first, given)
    const again = await answered(read, rest.headers)
    const fits = rest.same(again.response)
    if (cancelled || !fits) {
      letGo(again.response)
      again.watch.end()
    }
    if (cancelled) return
    if (!fits)
      throw again.response.ok ? refusal(read, undefined, CHANGED) : refusal(read, again.response)
    reader = readerOf(again.response, again.watch)
  }
  const next = async (): Promise<Uint8Array | undefined> => {
    while (!cancelled)
      try {
        const { done, value } = await reader!.read()
        if (cancelled || (done && given >= announced)) return undefined
        if (done) throw new TypeError(`the body ended at byte ${given} of ${announced}`)
        given += value.byteLength
        return value
      } catch (cause) {
        if (!cancelled) await resume(cause)
      }
    return undefined
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await next()
      if (cancelled) return
      if (chunk) controller.enqueue(chunk)
      else controller.close()
    },
    cancel(reason) {
      cancelled = true
      // A body already cut has nothing to let go: its failure is the read's no more.
      return reader?.cancel(reason).catch(() => {})
    },
  })
  return new Response(body, { status, statusText, headers })
}

/**
 * Reads `url` by THE ENGINE'S ONE READ POLICY. A failure that may pass (`transient`: the network,
 * a request that brought nothing for the activity watch's wait, a 408, 425, 429 or 5xx, a body cut
 * on its way or short of its range) is asked again — the request with its body: the bytes come
 * whole or not at all — after a full-jitter wait that doubles from 250 ms to 8 s, never under the
 * server's `Retry-After` (capped, `RETRY_AFTER_CAP_MS`), `QUICK_TRIES` requests in all; every
 * request waits behind the connectivity gate while the link is down (`connectivity.ts`). A refusal
 * another request would meet again — a 404, a 403 — is not asked twice. What still fails is
 * refused by an `EngineError` naming the address; a caller that keeps a read alive longer — the
 * page streamer (`../streaming/failures.ts`) — takes it from there. An aborted `signal` rejects
 * with its reason and asks nothing more; `request` goes with every request: its `headers` (a
 * texture tile's `Range`), its `priority` (a file no image waits for, `low`). The SDK guide states
 * this policy (docs/sdk/create-a-world.md, « Files over HTTP »).
 */
export async function checked(
  url: string,
  signal?: AbortSignal,
  request: Pick<RequestInit, 'headers' | 'priority'> = {},
) {
  const read: Read = { url, origin: originOf(url), signal, request, failures: 0 }
  const { response, watch } = await answered(read)
  if (response.ok) return resumable(read, response, watch)
  letGo(response)
  watch.end()
  throw refusal(read, response)
}
/** The ms the server asked to wait before `error`'s request is sent again (`Retry-After`, capped),
 *  0 when it asked none. */
export const retryAfterOf = (error: unknown) => {
  const wait = error instanceof EngineError ? error.details.retryAfter : undefined
  return typeof wait === 'number' ? wait : 0
}
/** `checked` for a file that may be absent: its 404, or the 403 of a store that hides what it
 *  lacks (`ABSENT`), answers `null`; any other refusal still rejects. */
export const optionalFile = (url: string, signal?: AbortSignal) =>
  checked(url, signal).catch((error: unknown) => {
    if (ABSENT.has(refusedStatus(error) ?? 0)) return null
    throw error
  })
