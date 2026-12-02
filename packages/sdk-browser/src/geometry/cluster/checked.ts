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
import { letGo, watchActivity } from './activityWatch.ts'
import { heldFolders } from '../streaming/heldFolders.ts'
import { link, offline } from './connectivity.ts'
import { answeredBy } from './probe.ts'
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { QUICK_TRIES, quickWait } from './readBackoff.ts'
import { resumable, type Answered, type Resumer } from './resumedBody.ts'
import { mixedContent, originOf, resolved, unserved, unsendable } from './readArguments.ts'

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
/** Whether `error` is `checked`'s refusal. */
const isRefusal = (error: unknown): error is EngineError =>
  error instanceof EngineError && error.code === 'RESOURCE_HTTP_ERROR'
/** The HTTP status `error` was refused with (`checked`), `null` for none: the network, or an
 *  error of another kind — one whose details carry the status of an answer taken (a JSON that
 *  does not parse) is no refusal. */
export const refusedStatus = (error: unknown) => {
  const status = isRefusal(error) ? error.details.status : null
  return typeof status === 'number' ? status : null
}
/** Whether `error` is `checked`'s refusal of an address cut off — CORS, a blocker, mixed content,
 *  an address no network serves (`details.cutOff`) —: refused for the session. */
export const cutOffError = (error: unknown) => isRefusal(error) && error.details.cutOff === true
/** Whether the read that failed with `error` is worth asking again, the one answer every reader
 *  asks: not where it would fail again — an address cut off, a 4xx (`transient`) —; an error of
 *  another kind is. */
export const retriableError = (error: unknown) =>
  !cutOffError(error) && transient(refusedStatus(error))
/** Whether `error` is `checked`'s refusal for a cause that may pass (`retriableError`) — a
 *  timeout, a rate limit, a server error, the link —, its quick tries spent or its server's named
 *  wait handed back (`ReadRequest.held`): never a reason to give a read up for good. */
export const transientError = (error: unknown) => isRefusal(error) && retriableError(error)
export { letGo }
/** What an optional file's absence answers: a 404, or the 403 of a store that hides what it lacks. */
const ABSENT = new Set([403, 404])

/** Why the address of a read whose origin is reached fails (`blamed`), and whether it is cut off
 *  by that: else the link failed it, a cause that may pass. */
type Blame = { why: string; cutOff: boolean }
/** What goes with every request of a read (`checked`): its `headers`, its `priority`; and, for a
 *  read that holds one of its reader's slots, `held`, the signal that it is wanted no more. */
export type ReadRequest = Pick<RequestInit, 'headers' | 'priority'> & { held?: AbortSignal }
/** One read: its address resolved (`url`) and as its caller named it, its refusal's (`named`), its
 *  origin, the signal of its waits and of each request it sends — its caller's, and its `held` —,
 *  its caller's alone, which the request in flight follows (`own`), whether it holds a slot, what
 *  goes with every request, its failures in a row, its body's cuts with no byte between, when its
 *  origin was last reached as it first failed since its last answer (`link.reached`, −1 none), its
 *  address suspected (`spent`): the tries left to confirm it. */
type Read = {
  url: string
  named: string
  origin: string
  signal: AbortSignal | undefined
  own: AbortSignal | undefined
  holds: boolean
  request: Pick<RequestInit, 'headers' | 'priority'>
  failures: number
  cuts: number
  reachedAt: number
  suspect: { left: number } | undefined
}
/** The tries that confirm a suspected address before it is judged again, and their wait, ms. */
const CONFIRMS = 2,
  CONFIRM_WAIT_MS = 1_000
/** One request of a read: its answer and the watch on it, or what it failed by and whether by the
 *  network — not the activity watch's silence. */
type Asked = Answered | { response?: undefined; cause: unknown; network: boolean }

/** `read`'s refusal: the answer it got, or the cause it failed by, with no status — `cutOff` when
 *  its address is cut off. */
function refusal(read: Read, response?: Response, cause?: unknown, cutOff = false) {
  const { named: url, failures } = read
  if (!response) {
    const tries = !failures ? '' : failures === 1 ? ' (one request)' : ` (${failures} requests)`
    return new EngineError('RESOURCE_HTTP_ERROR', `${url}: ${String(cause)}${tries}`, {
      url,
      status: null,
      contentType: null,
      ...(cutOff && { cutOff }),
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
 *  its answer told to the gate; an aborted signal rejects with its reason, the request once sent
 *  following its caller's alone (`own`). A failure is the
 *  activity watch's silence where its signal aborted, the network's where it is a network error (a
 *  `TypeError`) or an abort of no one's that we know (a page's `window.stop()`); any other is
 *  refused as it came. */
async function requested(read: Read, headers = read.request.headers): Promise<Asked> {
  const { url, origin, signal, own, request } = read
  signal?.throwIfAborted()
  const held = heldFolders.answer(url, headers)
  if (held) return { response: held, watch: watchActivity(own) }
  const gate = link.ready(origin, signal)
  if (gate) await gate
  signal?.throwIfAborted()
  const watch = watchActivity(own)
  try {
    const response = await fetch(url, { ...request, headers, signal: watch.signal })
    link.answered(origin, url)
    return { response, watch }
  } catch (cause) {
    watch.end()
    signal?.throwIfAborted()
    // The watch's own, whatever the error says: an older Safari rejects with an `AbortError`.
    const silence = watch.signal.aborted
    const aborted = cause instanceof DOMException && cause.name === 'AbortError'
    if (!silence && !aborted && !(cause instanceof TypeError)) throw refusal(read, undefined, cause)
    return { cause, network: !silence }
  }
}

/** The quick tries of `read` spent on the network: its origin reached since it began failing — a
 *  read answered, its gate's probe —, its address alone may be at fault (`blamed`), suspected then
 *  and confirmed by `CONFIRMS` more tries (`confirmed`); else its gate closes, the read waits. */
async function spent(read: Read) {
  read.failures = 0
  if (!(link.reached(read.origin) > read.reachedAt)) return link.close(read.origin, read.url)
  if (await blamed(read)) read.suspect = { left: CONFIRMS }
}

/** Why `read`'s address alone fails, its origin reached, by what its own probe proves
 *  (`answeredBy`): answered in `cors`, the address is served and the page may read it — the link
 *  failed the read, a cause that may pass —; answered in `no-cors` alone, it is reachable and the
 *  page refused it, CORS or a refusal, cut off; failed, but its origin's answered, a block, cut off.
 *  None — offline, or both probes failed: the network down after all —, its origin's gate closed,
 *  where the read waits. */
async function blamed(read: Read): Promise<Blame | undefined> {
  const { origin, url, signal } = read
  if (!offline()) {
    const by = await answeredBy(url, signal)
    if (by === 'cors') return { why: 'the link drops its requests', cutOff: false }
    if (by) return { why: 'CORS or refused', cutOff: true }
    if (await link.probe(origin, signal)) return { why: 'blocked or refused', cutOff: true }
  }
  link.close(origin, url)
  return undefined
}

/** `read`, its address suspected, failed again by the network, `cause`: one try less to confirm
 *  it, after a short wait; none left, it is judged again (`blamed`) — refused by name, cut off or
 *  for a cause that may pass, or, offline or an outage begun meanwhile, suspected no more, waiting
 *  at its gate. */
async function confirmed(read: Read, cause: unknown) {
  if (--read.suspect!.left > 0) return pause(CONFIRM_WAIT_MS, read.signal)
  const blame = await blamed(read)
  read.suspect = undefined
  read.signal?.throwIfAborted() // a caller gone while it was judged: its reason, no verdict
  if (blame) {
    const why = `cannot read ${read.named}: ${blame.why} (${String(cause)})`
    throw refusal(read, undefined, why, blame.cutOff)
  }
}

/** The failure of `read` that may pass, counted and waited out (`quickWait`, above the server's
 *  `Retry-After`); its quick tries spent, an answer's is its refusal, the network's goes on
 *  (`spent`). A read that holds a slot never waits in it for a server that named a wait: refused
 *  at once, the wait in its refusal. */
async function failedOnce(read: Read, response?: Response) {
  const named = response ? retryAfter(response) : 0
  if (named > 0 && read.holds) throw refusal(read, response)
  if (read.reachedAt < 0) read.reachedAt = link.reached(read.origin)
  if (++read.failures < QUICK_TRIES) return pause(quickWait(read.failures, named), read.signal)
  if (response) throw refusal(read, response)
  await spent(read)
}

/** `read`'s first answer another request would not change, asked with `headers`: asked again while
 *  it fails in a way that may pass (`transient`) — the network's as long as it is down, told to
 *  its gate but the tries that confirm a suspect —, refused once its quick tries are spent on a
 *  server's refusals, or once its address is cut off (`confirmed`). */
async function answered(read: Read, headers?: HeadersInit) {
  for (;;) {
    const asked = await requested(read, headers)
    if (!asked.response) {
      const why = unserved(read.url)
      if (why) throw refusal(read, undefined, `${why} (${String(asked.cause)})`, true)
      if (read.suspect && asked.network) await confirmed(read, asked.cause)
      else {
        link.failed(read.origin, read.url)
        await failedOnce(read)
      }
      continue
    }
    read.suspect = undefined
    read.reachedAt = -1
    const { response, watch } = asked
    if (!transient(response.status)) return asked
    letGo(response)
    watch.end()
    await failedOnce(read, response)
  }
}

/** What a body of `read` asks to be taken up where it was cut (`resumable`): a cut comes after its
 *  server answered, told to the gate's burst; `QUICK_TRIES` of them with no byte between are
 *  judged — its origin answering its probe, the body is the fault (an undecodable one, a reset, a
 *  silence), refused by a cause that may pass; offline or the origin silent, its gate closes and
 *  the read waits there —; a byte landed is progress; the body's cancel lets its waits and its
 *  request go too (`stop`). */
const resumerOf = (read: Read): Resumer => ({
  headers: read.request.headers,
  sameOrigin: !globalThis.location || read.origin === globalThis.location.origin,
  async cut(cause, stop) {
    const { origin, url, signal } = read
    signal?.throwIfAborted()
    link.failed(origin, url)
    const both = signalWith(stop, signal)
    if (++read.cuts < QUICK_TRIES) return pause(quickWait(read.cuts), both)
    read.cuts = 0
    const judged = !offline() && (await link.probe(origin, both))
    signal?.throwIfAborted()
    if (judged) throw refusal(read, undefined, cause)
    link.close(origin, url)
  },
  progressed() {
    read.failures = read.cuts = 0
    read.suspect = undefined
    read.reachedAt = -1
  },
  async again(headers, stop) {
    const { signal: outer, own } = read
    read.signal = signalWith(stop, outer)
    read.own = signalWith(stop, own)
    try {
      return await answered(read, headers)
    } finally {
      read.signal = outer
      read.own = own
    }
  },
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
 * origin answered meanwhile: its address alone is suspected, probed, and still failing by the
 * network twice more it is refused by name (`spent`) — cut off where its probe proves the page
 * refused it (CORS, a block, a refusal), for a cause that may pass where its probe answered as a
 * read is (the link dropping its requests). An
 * http address on an https page is refused at once (mixed content), as are a failure that is no
 * network error and one of an address no network serves. A refusal another request would meet
 * again — a 404, a 403 — is not asked twice. What fails is refused by an `EngineError` naming the
 * address; a caller that keeps a read alive longer — the page streamer
 * (`../streaming/failures.ts`) — takes it from there. An aborted `signal` rejects with its reason
 * and asks nothing more; `request` goes with every request: its `headers` (a texture tile's
 * `Range`), its `priority` (a file no image waits for, `low`). A read that holds one of its
 * reader's slots (a page's transfer, a texture level's read) says so by `request.held`: a wait its
 * server names (`Retry-After`) is not waited in the slot — refused at once, the wait in the
 * refusal, for its reader's failure policy to wait out —; once `held` aborts no further request is
 * sent — the one in flight lands —, the read rejecting with its reason. The SDK guide states this policy
 * (docs/sdk/create-a-world.md, « Files over HTTP »).
 */
export async function checked(
  url: string,
  signal?: AbortSignal,
  { held, ...request }: ReadRequest = {},
) {
  // Resolved once against the page: every request, probe and gate of the read names it so.
  const named = url
  if (!heldFolders.holds(url)) url = resolved(url)
  const read: Read = {
    url,
    named,
    origin: originOf(url),
    signal: held ? signalWith(held, signal) : signal,
    own: signal,
    holds: held !== undefined,
    request,
    failures: 0,
    cuts: 0,
    reachedAt: -1,
    suspect: undefined,
  }
  const unsent = unsendable(url, signal, request)
  if (unsent) throw unsent
  const mixed = mixedContent(url)
  if (mixed) throw refusal(read, undefined, mixed, true)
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
