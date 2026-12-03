import type { GpuPageContext, ResidentPage } from './types.ts'
import { behind } from '../../../gpu/core/behind.ts'
import { commitGpuPage } from './commit.ts'
import { isGeometryPage } from '../install/installer.ts'
import { checkDependencies, checkRoom, placeOf, placesFor, refusal } from './loadPlace.ts'
import { refusedStatus } from '../../cluster/checked.ts'

/** `pinned` pins the page inside the queued operation: no resize queued behind the load runs between
 *  its arrival and its pin, so a pinned page is never ranked as an unpinned one. `priority` is its
 *  read's. `victim` is a page the host gives up for it (`../../residency/streamedPages.ts`): the
 *  slot of its streaming page is the arrival's, every page there evicted as the arrival is written
 *  — drawn until then —, unless the arrival's streaming page holds a place already, or the victim
 *  left or was pinned meanwhile, the arrival then taking a free slot. A page absent at the
 *  request is read at once — reads overlap, uploads stay in order —, its bytes left unused when the
 *  page is resident by its turn; a page resident at the request is read only if it left by its
 *  turn. A failure fails the load, and its source says when the page is asked again
 *  (`geometry/streaming/failures.ts`). A page absent when the pool has no free place and no victim
 *  named is refused at once, read for nothing never. `dependencies` are the keys of one page of each
 *  streaming page its own depends on, in the order of its list, resident when it is installed: the
 *  page names vertices of their clusters (`../install/installer.ts`). */
export function createGpuPageLoader(context: GpuPageContext, pin: Pin) {
  const { resident, state, reader } = context
  const { emit, now } = reader
  return function load(
    key: string,
    signal?: AbortSignal,
    pinned?: boolean,
    priority?: number,
    victim?: string,
    dependencies?: readonly string[],
  ): Promise<ResidentPage> {
    const abortListener =
      emit && signal
        ? () =>
            emit('gpu-page-abort', 'GPU load cancelled', () => ({
              version: 1,
              key,
              reason: String(signal.reason ?? 'aborted'),
            }))
        : undefined
    if (abortListener) signal!.addEventListener('abort', abortListener, { once: true })
    const requestStarted = now()
    emit?.('gpu-page-request', 'GPU page request received', () => ({
      version: 1,
      key,
      resident: resident.has(key),
      loading: state.loading,
    }))
    if (!resident.has(key) && victim === undefined && placesFor(context, key) <= 0) {
      if (abortListener) signal!.removeEventListener('abort', abortListener)
      return Promise.reject(refusal(context, key, 'no-free-slot'))
    }
    const job: Load = {
      key,
      signal,
      pinned,
      priority,
      victim,
      dependencies,
      abortListener,
      requestStarted,
      fetched: resident.has(key) ? undefined : readOf(context, key, signal, priority),
    }
    state.loading++
    return behind(state, () => runLoad(context, pin, job))
  }
}

/** `signal` joined with the pool's dispose, made once for a signal that many loads share. */
const joined = new WeakMap<AbortSignal, WeakMap<AbortSignal, AbortSignal>>()
function cancelledBy(signal: AbortSignal, dispose: AbortSignal) {
  let own = joined.get(signal)
  if (!own) joined.set(signal, (own = new WeakMap()))
  let both = own.get(dispose)
  if (!both) own.set(dispose, (both = AbortSignal.any([signal, dispose])))
  return both
}

/** `key`'s read, cancelled by `signal` or by the pool's dispose. */
const readOf = (
  { abort, reader }: GpuPageContext,
  key: string,
  signal: AbortSignal | undefined,
  priority: number | undefined,
) => reader.read(key, signal ? cancelledBy(signal, abort.signal) : abort.signal, priority)

type Pin = (key: string) => void
/** One load as its queued operation reads it. */
type Load = {
  key: string
  signal: AbortSignal | undefined
  pinned: boolean | undefined
  priority: number | undefined
  /** The page the host gives up for it, by key. */
  victim: string | undefined
  /** One page of each streaming page its own depends on, by key, in the order of its list: where
   *  the clusters a page names vertices of are found. */
  dependencies: readonly string[] | undefined
  abortListener: (() => void) | undefined
  requestStarted: number
  /** Its read, started with the request when the page was absent. */
  fetched: Promise<Uint8Array> | undefined
}

/** `job`'s page committed from the `bytes` read: checked against the room of its place and
 *  against its list of dependencies, then written in the place found for it — its victim's, when
 *  the page the host gives up for it is still resident and unpinned. */
function commitLoaded(context: GpuPageContext, job: Load, bytes: Uint8Array) {
  const { key, dependencies } = job
  checkRoom(context, key, bytes)
  const named = checkDependencies(context, key, bytes, dependencies)
  const given = job.victim === undefined ? undefined : context.resident.get(job.victim),
    victim = given && !context.eviction.isPinned(given.key) ? given : undefined
  const place = placeOf(context, key, victim)
  return commitGpuPage(context, key, bytes, place, job.requestStarted, dependencies, named)
}

/** The load's turn in the queue: the resident page, or the bytes read, checked and committed. */
async function runLoad(context: GpuPageContext, pin: Pin, job: Load): Promise<ResidentPage> {
  const { resident, state, check, eviction } = context
  const { report, emit, now } = context.reader
  const { key, pinned, signal, abortListener } = job
  const queueStarted = now()
  try {
    check(signal)
    emit?.('gpu-page-queue-wait', 'GPU load CPU queue wait finished', () => ({
      version: 1,
      key,
      durationMs: report ? queueStarted - job.requestStarted : null,
    }))
    const existing = residentHit(context, key)
    if (existing) {
      if (pinned) pin(key)
      return existing
    }
    emit?.('gpu-page-cache-miss', 'Page absent from GPU residency', () => ({
      version: 1,
      key,
      source: 'page-source',
    }))
    const bytes = await (job.fetched ?? readOf(context, key, signal, job.priority))
    check(signal)
    // A geometry page is staged for the install passes, whose code may still be on its way and
    // which may still compile: no page is taken as resident before they can write it.
    const arriving = isGeometryPage(bytes) ? context.install.ready() : undefined
    if (arriving) {
      await arriving
      check(signal)
    }
    const page = commitLoaded(context, job, bytes)
    if (pinned) pin(key)
    return page
  } catch (error) {
    emit?.('gpu-page-error', 'GPU load failed', () => ({
      version: 1,
      key,
      status: refusedStatus(error),
      aborted: signal?.aborted === true || context.abort.signal.aborted,
      error: String(error),
      resident: resident.size,
      pinned: eviction.pinnedCount,
    }))
    throw error
  } finally {
    if (abortListener) signal!.removeEventListener('abort', abortListener)
    state.loading--
  }
}

/** The page already resident; undefined when absent. */
function residentHit({ resident, reader }: GpuPageContext, key: string) {
  const existing = resident.get(key)
  if (!existing) return undefined
  reader.emit?.('gpu-page-cache-hit', 'GPU page already resident', () => ({
    version: 1,
    key,
    offset: existing.offset,
    generation: existing.generation,
    source: 'resident-cache',
  }))
  return existing
}
