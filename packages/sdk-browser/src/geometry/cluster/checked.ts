/**
 * The engine's one HTTP loader (`checked`) and its one read policy: what may pass is asked again,
 * the request and its body alike, after a full-jitter wait (`readBackoff.ts`), every request
 * behind its origin's connectivity gate (`connectivity.ts`); what would fail again is refused at
 * once; one refusal code, `RESOURCE_HTTP_ERROR`, naming the address, abort through the caller's signal. A
 * folder held in memory (`../streaming/heldFolders.ts`) is read through it, as a server's, with no
 * request. It imports nothing that touches the page, so a worker loads it alone.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { RETRY_AFTER_CAP_MS } from './retryCap.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { watchActivity } from './activityWatch.ts'
import { heldFolders } from '../streaming/heldFolders.ts'
import { link, probe } from './connectivity.ts'
import { QUICK_TRIES, quickWait } from './readBackoff.ts'
import { resumable, type Resumer } from './resumedBody.ts'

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
/** Whether `error` is `checked`'s refusal for a cause that may pass — a timeout, a rate limit, a
 *  server error —, its quick tries spent: never a reason to give a read up for good. An address cut
 *  off (`cutOff`) is none: it would fail again. */
export const transientError = (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'RESOURCE_HTTP_ERROR' &&
  retriableError(error) &&
  error.details.cutOff !== true
/** A refused answer's body let go at once, not left to hold its connection until collected. */
export const letGo = (response: Response) => void response.body?.cancel().catch(() => {})
/** What an optional file's absence answers: a 404, or the 403 of a store that hides what it lacks. */
const ABSENT = new Set([403, 404])

/** One read: its address and origin, its caller's signal, what goes with every request, its
 *  failures in a row — its requests and its body's cuts alike —, how many times its origin was
 *  reached when it first failed since its last answer (`link.reached`, −1 none), and whether its
 *  address is suspected cut off: its server answered a probe of it (`spent`). */
type Read = {
  url: string
  origin: string
  signal: AbortSignal | undefined
  request: Pick<RequestInit, 'headers' | 'priority'>
  failures: number
  reachedAt: number
  suspected: boolean
}
type Watch = ReturnType<typeof watchActivity>
/** One request of a read: its answer and the watch on it, or what it failed by and whether by the
 *  network — not the activity watch's silence. */
type Asked =
  { response: Response; watch: Watch } | { response?: undefined; cause: unknown; network: boolean }

/** The origin of `url`, its connectivity gate's (`link`); none for an address with none. */
function originOf(url: string) {
  try {
    return new URL(url, globalThis.location?.href).origin
  } catch {
    return ''
  }
}

/** `read`'s refusal: the answer it got, or the cause it failed by, with no status — `cutOff` when
 *  its address is cut off. */
function refusal(read: Read, response?: Response, cause?: unknown, cutOff = false) {
  const { url, failures } = read
  if (!response) {
    const tries = failures === 1 ? 'one request' : `${failures} requests`
    return new EngineError('RESOURCE_HTTP_ERROR', `${url}: ${String(cause)} (${tries})`, {
      ...{ url, status: null, contentType: null, ...(cutOff && { cutOff }) },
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
 *  its network failure told to the gate; an aborted signal rejects with its reason. */
async function requested(read: Read, headers = read.request.headers): Promise<Asked> {
  const { url, origin, signal, request } = read
  signal?.throwIfAborted()
  const held = heldFolders.answer(url, headers)
  if (held) return { response: held, watch: watchActivity(signal) }
  const gate = link.ready(origin, signal)
  if (gate) await gate
  signal?.throwIfAborted()
  const watch = watchActivity(signal)
  try {
    const response = await fetch(url, { ...request, headers, signal: watch.signal })
    link.answered(origin)
    return { response, watch }
  } catch (cause) {
    watch.end()
    signal?.throwIfAborted()
    link.failed(origin, url)
    return { cause, network: !(cause instanceof DOMException && cause.name === 'TimeoutError') }
  }
}

/**
 * The quick tries of `read` spent on the network. Its origin reached since it began failing — a
 * read answered, its gate's probe —, the network is up there: its address alone is suspected,
 * probed (`probe`), and answering it is asked once more, a failure by the network then its cut-off
 * (`answered`). Else its origin's gate closes and the read waits there, as long as it takes.
 */
async function spent(read: Read) {
  read.failures = 0
  if (link.reached(read.origin) !== read.reachedAt && (await probe(read.url))) read.suspected = true
  else link.close(read.origin, read.url)
}

/** The failure of `read` that may pass, counted and waited out (`quickWait`, above the server's
 *  `Retry-After`); its quick tries spent, an answer's is its refusal, the network's goes on
 *  (`spent`). */
async function failedOnce(read: Read, response?: Response) {
  if (read.reachedAt < 0) read.reachedAt = link.reached(read.origin)
  if (++read.failures < QUICK_TRIES)
    return pause(quickWait(read.failures, response ? retryAfter(response) : 0), read.signal)
  if (response) throw refusal(read, response)
  await spent(read)
}

/** `read`'s first answer another request would not change, asked with `headers`: asked again while
 *  it fails in a way that may pass (`transient`) — the network's as long as it is down —, refused
 *  once its quick tries are spent on a server's refusals, or once its address is cut off: a server
 *  that answered a probe of it, its next request failed still by the network — CORS, a refusal. */
async function answered(read: Read, headers?: HeadersInit) {
  for (;;) {
    const asked = await requested(read, headers)
    if (!asked.response) {
      if (read.suspected && asked.network) {
        const cut = `cannot read ${read.url}: CORS or refused (${String(asked.cause)})`
        throw refusal(read, undefined, cut, true)
      }
      await failedOnce(read)
      continue
    }
    read.suspected = false
    read.reachedAt = -1
    const { response, watch } = asked
    if (!transient(response.status)) return asked
    letGo(response)
    watch.end()
    await failedOnce(read, response)
  }
}

/** What a body of `read` asks to be taken up where it was cut (`resumable`): a cut is the
 *  network's, its answer came — no CORS, no refusal. */
const resumerOf = (read: Read): Resumer => ({
  headers: read.request.headers,
  sameOrigin: !globalThis.location || read.origin === globalThis.location.origin,
  async cut() {
    read.signal?.throwIfAborted()
    link.failed(read.origin, read.url)
    await failedOnce(read)
  },
  again: (headers) => answered(read, headers),
  refuse: (response, cause) => refusal(read, response, cause),
})

/**
 * Reads `url` by THE ENGINE'S ONE READ POLICY. A failure that may pass (`transient`: the network,
 * a request that brought nothing for the activity watch's wait, a 408, 425, 429 or 5xx, a body cut
 * on its way or short of its range, taken up where it stopped: `resumedBody.ts`) is asked again
 * after a full-jitter wait that doubles from 250 ms to 8 s, above the server's `Retry-After`
 * (capped, `RETRY_AFTER_CAP_MS`), `QUICK_TRIES` requests in all, every request behind its origin's
 * connectivity gate (`connectivity.ts`). The network's failure is never refused: its tries spent,
 * the read waits at its gate, holding its place, as long as the network is down — but where its
 * origin answered meanwhile: its address alone is probed and asked once more, and still failing
 * by the network it is cut off — CORS, a refusal —, refused by name (`answered`). A
 * refusal another request would meet again — a 404, a 403 — is not asked twice. What fails is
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
  const read: Read = {
    url,
    origin: originOf(url),
    signal,
    request,
    failures: 0,
    reachedAt: -1,
    suspected: false,
  }
  const { response, watch } = await answered(read)
  if (response.ok) return resumable(response, watch, resumerOf(read))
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
