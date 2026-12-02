/**
 * ONE REQUEST OF A TRANSFER: a page's file, or the ranges end to end of one file the queue merged
 * (`queueRanges.ts`), read by one HTTP Range through the page cache every load and session reads
 * through (`PageCache.readRange`: a server that ignores the Range answers the whole file, kept as
 * one entry of the cache among the pages, evicted as they are). Each page is checked against what
 * it announced (`fetchAttempt.ts`), counted, and kept in the cache unless its askers keep it
 * (`StreamPage.kept`). Read by the engine's one read policy (`checked`): a read the network fails
 * waits at its origin's gate, holding its transfer's place; what an answer still refuses is the
 * failure policy's (`failures.ts`), which waits out a server's refusal that may pass and gives up
 * only on one that would fail again, or an address cut off. A transfer holds its slot: a server
 * that names a wait (`Retry-After`) is waited out of it, by the failure policy, and a transfer none
 * wants any more (`held`) sends no request after the one in flight (`checked`). A page made at run time is no file: it
 * is read where it is held (`served.ts`), with no request at all.
 */
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { checked } from '../cluster/checked.ts'
import type { HeldRangeAsk } from '../cluster/ranged.ts'
import { corruptObject } from '../cluster/verified.ts'
import { inflateRaw } from '../cluster/inflateRaw.ts'
import type { Job, StreamContext, StreamPage } from './types.ts'
import { checkedPages, emitCorruption } from './fetchAttempt.ts'
import { served } from './served.ts'

/** What a transfer brings each of its jobs: its page's bytes, or what its read failed by. */
export type Landed =
  { bytes: Uint8Array; cause?: undefined } | { bytes?: undefined; cause: unknown }
/** The pages of `jobs` read by one transfer on `signal`, till `held` lets it go: what each job
 *  lands with (`createStreamingFetcher`'s `read`). */
export type ReadJobs = (
  jobs: readonly Job[],
  signal: AbortSignal,
  held: AbortSignal,
) => Promise<Landed[]>

/** One request of `pages` under `base`: a page's file, or the ranges end to end of one file,
 *  read through `store`, from the slot its transfer holds till `held` lets it go. */
async function request(
  { base, store }: StreamContext,
  pages: readonly StreamPage[],
  signal: AbortSignal,
  held: AbortSignal,
) {
  const [first] = pages,
    last = pages[pages.length - 1]
  if (!first.range)
    return (await checked(new URL(first.url, base).href, signal, { held })).arrayBuffer()
  const { offset } = first.range,
    bytes = last.range!.offset + last.bytes - offset
  const file = new URL(first.range.file, base).href
  const asked: HeldRangeAsk = { signal, held }
  return store.readRange(file, offset, bytes, asked)
}

/** `own`, the proven bytes of `page`: inflated when it is stored as raw DEFLATE, refused when
 *  they inflate to other than the size announced (the `INVALID_CACHE` of a failed check). */
async function decoded({ emit }: StreamContext, page: StreamPage, own: Uint8Array) {
  const { url, decodedBytes } = page
  if (decodedBytes === undefined) return own
  const inflated = await inflateRaw(own, decodedBytes).catch(() => undefined)
  if (inflated?.byteLength === decodedBytes) return inflated
  emitCorruption(emit, url)
  if (inflated)
    throw corruptObject(url, { ...page, bytes: decodedBytes }, inflated.byteLength, undefined)
  throw new EngineError(
    'INVALID_CACHE',
    `Corrupt cache object: its raw DEFLATE does not inflate to the ${decodedBytes} bytes announced`,
    { url, bytes: own.byteLength, expected: decodedBytes, sha256: page.sha256 },
  )
}

/** `page` read where it is held in memory (`served`): no request, no check — its bytes never
 *  travelled —, kept in the cache as a read page is, unless its askers keep it. */
async function readHeld({ state, store }: StreamContext, page: StreamPage, signal: AbortSignal) {
  try {
    const bytes = await served.read(page.url, signal)
    if (page.kept !== false) store.put(page.url, bytes, page.sha256)
    state.bytesRead += bytes.byteLength
    state.loaded++
    return { bytes }
  } catch (cause) {
    return { cause }
  }
}

/** The reads of `context`'s transfers (`read`), a page's bytes kept in its cache. */
export function createStreamingFetcher(context: StreamContext) {
  const { catalog, emit, state, store } = context
  /** The pages of `jobs` read by one request on `signal`, till `held` lets their transfer go: what
   *  each job lands with. */
  const read: ReadJobs = async (jobs, signal, held) => {
    const pages = jobs.map((job) => catalog.get(job.url)!)
    // A held page is no file: no range joins it to another, so its transfer is its alone.
    if (served.holds(pages[0].url))
      return Promise.all(pages.map((page) => readHeld(context, page, signal)))
    for (const { url, bytes } of pages)
      emit?.('page-read-start', 'Page read started', () => ({
        version: 1,
        url,
        expectedBytes: bytes,
      }))
    // Its round trip runs until the pages' bytes have landed.
    const sent = cpuNow()
    let buffer: ArrayBuffer
    try {
      buffer = await request(context, pages, signal, held)
    } catch (cause) {
      return jobs.map(() => ({ cause }))
    }
    emit?.('page-read-end', 'Page read finished', () => ({
      version: 1,
      url: jobs[0].url,
      pages: jobs.length,
      actualBytes: buffer.byteLength,
      durationMs: msSince(sent),
    }))
    if (signal.aborted) return jobs.map(() => ({ cause: signal.reason }))
    const landed = await checkedPages(context, pages, buffer)
    return Promise.all(
      landed.map(async (own, at): Promise<Landed> => {
        if (!own.bytes) return { cause: own.refused }
        const page = pages[at]
        let bytes: Uint8Array
        try {
          bytes = await decoded(context, page, own.bytes)
        } catch (cause) {
          return { cause }
        }
        // A read dropped while it inflated keeps nothing.
        if (signal.aborted) return { cause: signal.reason }
        // Held under the stored bytes' digest, which names the inflated ones as surely.
        if (page.kept !== false) store.put(page.url, bytes, page.sha256)
        state.bytesRead += own.bytes.byteLength
        state.loaded++
        return { bytes }
      }),
    )
  }
  return { read }
}
