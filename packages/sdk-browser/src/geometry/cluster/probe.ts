/**
 * The probe of an address: whether its server answers, asked past every cache by a request of an
 * address of its own, never a read. What a connectivity gate (`connectivity.ts`) and the judging
 * of a failed request (`link.judge`, for a read and for an import of the engine's code) both ask.
 */
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { HTTP_ACTIVITY_TIMEOUT_MS, letGo } from './activityWatch.ts'
import { probeRefused } from './policyRefusals.ts'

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

/** What a probe of an address heard where its server answered it readably (`cors`): whether its
 *  status was `ok`, and its type (`Content-Type`, empty where none); an opaque answer tells
 *  neither. */
export type ProbeAnswer = { ok: boolean; type: string }

/** One request of `url` by `init`, its address made its own (`unique`) unless `as` is, past every
 *  cache, within the activity watch's wait (`HTTP_ACTIVITY_TIMEOUT_MS`): whether it was answered,
 *  whatever its status, opaque as it may be — its body let go at once —, a readable answer told to
 *  `heard`; `caller` aborting rejects with its reason. */
async function answers(
  url: string,
  init: RequestInit,
  caller?: AbortSignal,
  as = false,
  heard?: (answer: ProbeAnswer) => void,
) {
  const signal = signalWith(AbortSignal.timeout(HTTP_ACTIVITY_TIMEOUT_MS), caller)
  try {
    const response = await fetch(as ? url : unique(url), { ...init, cache: 'no-store', signal })
    if (response.type !== 'opaque')
      heard?.({ ok: response.ok, type: response.headers.get('content-type') ?? '' })
    letGo(response)
    return true
  } catch {
    caller?.throwIfAborted()
    return false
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
 * COEP — failing both is asked once more as it is, in `cors`. Unanswered, it is `'silent'`, or
 * `'unprobeable'` where the page's policy refused a probe of that address before (`connect-src`,
 * `probeRefused`): its failure says nothing of the network. What a readable answer said — its
 * status, its type — is told to `heard`.
 */
export async function probeOutcome(
  url: string,
  caller?: AbortSignal,
  heard?: (answer: ProbeAnswer) => void,
): Promise<ProbeOutcome> {
  const first = { method: 'GET', headers: { Range: 'bytes=0-0' }, mode: 'cors' } as const
  if (await answers(url, first, caller, false, heard)) return 'answered'
  if (await answers(url, { method: 'HEAD', mode: 'no-cors' }, caller)) return 'answered'
  const signed =
    globalThis.crossOriginIsolated === true && URL.canParse(url) && !!new URL(url).search
  if (signed && (await answers(url, first, caller, true, heard))) return 'answered'
  return probeRefused(url) ? 'unprobeable' : 'silent'
}

/** What a probe of an address says (`probeOutcome`): its server answered; silent; or no probe of
 *  it may go, the page's policy refusing them. */
export type ProbeOutcome = 'answered' | 'silent' | 'unprobeable'
