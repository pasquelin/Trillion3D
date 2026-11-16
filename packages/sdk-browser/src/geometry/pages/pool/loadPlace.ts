// Where a page's load lands: its home's room, its place and the victim it evicts, the places a
// load may take now, and the refusal said when none is left.
import type { GpuPageContext, ResidentPage } from './types.ts'
import { evictResident } from './commit.ts'
import { isGeometryPage } from '../install/installer.ts'
import { namedRanks } from './namedRanks.ts'
import { NO_PLACE } from './noPlace.ts'

/** The list of a page loaded without one: shared, not made again at each load. */
const UNLISTED: readonly string[] = []

/** A raw page fills its streaming page's place from its offset at most (`placement.ts`, `room`):
 *  one past it would write over its neighbour. A geometry page on disk is no measure of its place:
 *  the pass writes the resident page it makes of it, the bytes the source's gate proved the
 *  manifest's (`frame/backend/readPage.ts`), and skips one that would pass the room its job gives
 *  (`../install/transcodeWgsl.ts`). */
export function checkRoom(context: GpuPageContext, key: string, bytes: Uint8Array) {
  if (isGeometryPage(bytes)) return
  const room = context.placement.room(key)
  if (bytes.byteLength <= room && bytes.byteLength !== 0) return
  const { emit } = context.reader
  emit?.('gpu-page-corruption', 'Unexpected GPU page size', () => ({
    version: 1,
    key,
    reason: 'page-size-mismatch',
    expectedBytes: room,
    actualBytes: bytes.byteLength,
  }))
  emit?.('gpu-page-admission-blocked', 'Page refused by a GPU slot capacity', () => ({
    version: 1,
    key,
    reason: 'page-size-mismatch',
    expectedBytes: room,
    actualBytes: bytes.byteLength,
  }))
  throw new Error('PAGE_SIZE_MISMATCH')
}

/** A geometry page names vertices of the clusters of the streaming pages it depends on
 *  (`dependencies`, one page of each, in the order of its list): they must be resident when it is
 *  installed, else the load is refused as for want of a place — asked again once they are — before
 *  it takes one. A page of its own streaming page is no dependency: it arrives with it. A page that
 *  names a streaming page past its list (`namedRanks`) — loaded with a list shorter than its
 *  cook's, or none — is refused by name, `PAGE_DEPENDENCY_UNLISTED`, before it takes a place:
 *  installed, the vertices it names there would be zero. Returns the streaming pages it names, read
 *  here once: its install takes them from its load (`PageInstall.named`). */
export function checkDependencies(
  context: GpuPageContext,
  key: string,
  bytes: Uint8Array,
  dependencies: readonly string[] = UNLISTED,
) {
  if (!isGeometryPage(bytes)) return undefined
  const named = namedRanks(bytes)
  const unlisted = named?.find((rank) => rank > dependencies.length)
  if (unlisted !== undefined)
    throw new Error(`PAGE_DEPENDENCY_UNLISTED: ${key} names ${unlisted} of ${dependencies.length}`)
  const absent = dependencies.find(
    (page) => !context.resident.has(page) && !context.placement.sameUnit(page, key),
  )
  if (absent !== undefined) throw refusal(context, key, `dependency-absent:${absent}`)
  return named
}

/** The place of `key`'s page, `victim` — a page the host gives up for it, still resident and
 *  unpinned — evicted with every page of its streaming page; refused by name when no slot is free
 *  nor given. */
export function placeOf(context: GpuPageContext, key: string, victim: ResidentPage | undefined) {
  const place = context.placement.place(key, victim)
  if (typeof place === 'string') throw refusal(context, key, place)
  for (const page of place.victims) evictResident(context, page, 'capacity')
  return place
}

/** The places a load may take now without a victim: the free ones of `key`'s kind — root grains
 *  for one of the root cover (`placement.ts`) —, or for `key` whose streaming page holds a place
 *  already, that one. */
export const placesFor = (context: GpuPageContext, key?: string) =>
  key !== undefined && context.placement.holds(key) ? 1 : context.placement.freeFor(key)

/** `key` refused for lack of a place, and said. */
export function refusal(context: GpuPageContext, key: string, reason: string) {
  const { resident, slots, eviction } = context
  context.reader.emit?.('gpu-page-admission-blocked', 'No free GPU slot', () => ({
    version: 1,
    key,
    reason,
    resident: resident.size,
    slots,
    pinned: eviction.pinnedCount,
  }))
  return new Error(NO_PLACE)
}
