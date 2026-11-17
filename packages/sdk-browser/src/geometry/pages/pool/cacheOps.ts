import { evictResident } from './commit.ts'
import { behind } from '../../../gpu/core/behind.ts'
import { resizeGpuPages, type GrownPages } from './resize.ts'
import type { GpuPageContext } from './types.ts'
import type { RootSlots } from './placement.ts'
import { ABANDONED } from '../../../../../sdk-core/src/runtime/abandoned.ts'

/** Changes the pool size behind the loads in flight (`createGpuPageCache`, `resize`). */
export function resizeBehind(
  context: GpuPageContext,
  slots: number,
  grown?: GrownPages,
  roots?: RootSlots,
  most?: number,
) {
  const { state } = context
  return behind(state, () => {
    context.check()
    return resizeGpuPages(context, slots, grown, roots, most)
  })
}

/** Evicts `key` unless it is absent or pinned; true when it left. */
export function unloadPage(context: GpuPageContext, key: string) {
  const { emit } = context.reader
  const page = context.resident.get(key)
  if (!page) {
    emit?.('gpu-page-unload-refused', 'GPU unload refused', () => ({
      version: 1,
      key,
      reason: 'not-resident',
    }))
    return false
  }
  if (context.eviction.isPinned(key)) {
    emit?.('gpu-page-unload-refused', 'GPU unload refused', () => ({
      version: 1,
      key,
      offset: page.offset,
      generation: page.generation,
      reason: 'pinned',
    }))
    return false
  }
  evictResident(context, page, 'explicit-unload')
  context.placement.freed(page)
  return true
}

/** The pool's sizes and counters, each read of `pageCacheStats` written into one record. */
export interface PageCacheStats {
  /** The bytes of the pool's GPU buffer. */
  allocatedBytes: number
  /** The slots the pool holds, taken or free. */
  slots: number
  /** The root grains among them (`placement.ts`). */
  rootSlots: number
  /** The pages resident in the pool now. */
  residentPages: number
  /** Loads in flight: each takes a slot when it lands. */
  loading: number
  /** The bytes of pages read so far, as they came. */
  bytesRead: number
  /** The bytes written to the pool so far, each page padded to a word. */
  uploadedBytes: number
  /** The pages removed from residency so far. */
  evictions: number
  /** The pages pinned now, which eviction leaves alone. */
  pinned: number
}

/** A record of the pool's sizes and counters with nothing read yet, every field laid at once. */
export const noPageCacheStats = (): PageCacheStats => ({
  allocatedBytes: 0,
  slots: 0,
  rootSlots: 0,
  residentPages: 0,
  loading: 0,
  bytesRead: 0,
  uploadedBytes: 0,
  evictions: 0,
  pinned: 0,
})

/** The pool's sizes and counters, written into `into` — the record the cache keeps, the same at
 *  each read, so a read makes none — and returned. */
export function pageCacheStats(context: GpuPageContext, into: PageCacheStats) {
  const { state, roots } = context
  into.allocatedBytes = context.buffer.size
  into.slots = context.slots
  into.rootSlots = roots.slots
  into.residentPages = context.resident.size
  into.loading = state.loading
  into.bytesRead = state.bytesRead
  into.uploadedBytes = state.uploadedBytes
  into.evictions = state.evictions
  into.pinned = context.eviction.pinnedCount
  return into
}

/** Releases the pool: its pages forgotten at once, its buffer destroyed once the loads in flight
 *  settled. A pool is released at a session's teardown, or before its first image when a later
 *  budget won (`../../../frame/prepare/cache.ts`): no image follows to name it, nor to empty
 *  the frame-end retire list, and WebGPU frees it once the work submitted before is done. */
export function disposePageCache(context: GpuPageContext) {
  const { state, resident } = context
  if (state.disposed) return state.pending.then(() => {})
  context.reader.emit?.('gpu-page-dispose', 'GPU cache released', () => ({
    version: 1,
    resident: resident.size,
    loading: state.loading,
    evictions: state.evictions,
  }))
  state.disposed = true
  context.abort.abort(ABANDONED)
  resident.clear()
  context.eviction.clear()
  return behind(state, () => {
    context.install.dispose()
    context.buffer.destroy()
  })
}
