/**
 * The probe of an address: whether its server answers, asked past every cache by a request of an
 * address of its own, never a read. What a connectivity gate (`connectivity.ts`) and the judging
 * of one address (`checked.ts`) both ask.
 */
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { HTTP_ACTIVITY_TIMEOUT_MS } from './activityWatch.ts'
import { metPolicy, policySeen } from './pagePolicy.ts'

/** The probes sent so far, under a prefix of this load's own: each probe's address is its own
 *  (`unique`), never one an earlier load's cache holds. */
let probes = 0
const LOAD = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)

/** `url` with a query of its own (`t3d-probe`): no cache keyed by address — a service worker's, a
 *  proxy's — holds an answer for it, so only its server can answer. */
function unique(url: string) {
  if (!URL.canParse(url)) return url
  const own = new URL(url)
  own.searchParams.set('t3d-probe', `${LOAD}-${++probes}`)
  return own.href
}

/** One request of `url` by `init`, its address made its own (`unique`) unless `as` is, past every
 *  cache, within the activity watch's wait (`HTTP_ACTIVITY_TIMEOUT_MS`): whether it was answered,
 *  whatever its status, opaque as it may be — its body let go at once —, none (`undefined`) for a
 *  failure that met the page's Content-Security-Policy, no verdict on the network (`metPolicy`);
 *  `caller` aborting rejects with its reason. */
async function answers(url: string, init: RequestInit, caller?: AbortSignal, as = false) {
  const signal = signalWith(AbortSignal.timeout(HTTP_ACTIVITY_TIMEOUT_MS), caller),
    seen = policySeen()
  try {
    const answer = await fetch(as ? url : unique(url), { ...init, cache: 'no-store', signal })
    void answer.body?.cancel().catch(() => {})
    return true
  } catch {
    caller?.throwIfAborted()
    return (await metPolicy(seen)) ? undefined : false
  }
}

/**
 * Whether `url`'s server answers, by one of two requests past every cache; `caller` aborting
 * rejects with its reason. First a `GET` of its first byte in `cors`, as the reads go: a single
 * `Range` is safelisted, no preflight, and what a CORS rule allowing `GET` alone accepts; else a
 * `HEAD` in `no-cors` — an opaque answer is one —, for an address that sends no CORS. A page
 * isolated cross-origin (COEP `require-corp`) is answered by the first where the second fails.
 * Redirects are followed: the Fetch standard fails a cross-origin `no-cors` request of another
 * redirect mode. On a page isolated cross-origin, an address with a query of its own — a signed
 * one, which an extra query breaks into a 403 that sends no CORS, its `no-cors` HEAD refused by
 * COEP — failing both is asked once more as it is, in `cors`. None (`undefined`) where its first
 * request met the page's policy: no verdict on the network.
 */
export async function probe(url: string, caller?: AbortSignal) {
  const first = { method: 'GET', headers: { Range: 'bytes=0-0' }, mode: 'cors' } as const
  const asked = await answers(url, first, caller)
  if (asked !== false) return asked
  if (await answers(url, { method: 'HEAD', mode: 'no-cors' }, caller)) return true
  const signed =
    globalThis.crossOriginIsolated === true && URL.canParse(url) && !!new URL(url).search
  return signed && answers(url, first, caller, true)
}
