import { MIB } from '../../../../../math/src/constants.ts'
import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { createCacheEntries } from '../../../geometry/streaming/cacheEntries.ts'

/**
 * THE PAGE'S FIELDS BUILT AT RUN TIME, KEPT BY WHAT THEY ARE BUILT FROM (`runtimeFields.ts`). A field built at run time is CPU data
 * that depends on nothing but what its build reads: its tree's triangles (`RayTracingTree.digest`, taken in the worker that cut the mesh)
 * and its material's two-sidedness — every run-time build takes the default settings, and the code that builds it is the page's own,
 * the device's measure and the workers' whole one giving the same bytes (`cpuMeasure.ts`). Kept here, page-wide, the fields one session
 * built are every other's: a second world on the same device (a game started from its editor), a scene opened again, a session made
 * again after its device was lost no longer build again the fields of the triangles one before them built. The builds of the same
 * triangles under way are one field (`join`): the first of them to end with one gives it to the others, each session building on in its
 * own line meanwhile — a session builds the triangles once, its twins waiting for that build (`keptFields.ts`). Bounded by bytes
 * (`FIELD_CACHE_BYTES`), the least recently used leaving first, never by a timer. It holds no GPU resource nor anything of a session:
 * no device's loss nor session's end touches it. While a session holds a field, the bytes are the session's, held either way: the
 * bound counts what the page keeps past the sessions.
 */

/** The bytes the kept fields may hold, page-wide, beside every world's own CPU total (`world.budget.cpu`), which is a world's: a quarter
 *  of a world's default (`DEFAULT_CACHED_BYTES`). A field is at most some 0.9 MB, its grid's bound (a tetrahedron of 20 m and one of
 *  100 m both weigh 924 792 bytes); one of 4 m 0.3 MB, of 1 m 16 KB, a box of 50 cm 1.5 KB: some seventy of the largest, hundreds of
 *  a room's, thousands of props. */
const FIELD_CACHE_BYTES = 64 * MIB

/** A session's build of a key among the page's (`FieldCache.join`) ended, with `field` — kept, and given to the others — or none; once. */
export type FieldOffer = (field?: MeshField) => void

/** The fields kept, by `fieldKeyOf`, and the builds of them under way. */
export interface FieldCache {
  /** The field kept for `key`, marked used last; none where none is. */
  take(key: string): MeshField | undefined
  /** A build of `key` under way among the page's, ended with none where `signal` aborts first: `landed` told, a turn later, the field
   *  another build of `key` ends with first — none for a session that takes no field of the page (`sessionFieldCache`). */
  join(key: string, signal: AbortSignal, landed?: (field: MeshField) => void): FieldOffer
}

/** The bytes `field` holds: its mips' tables and bricks. */
const bytesOf = ({ mips }: MeshField) => {
  let bytes = 0
  for (const mip of mips) bytes += mip.indirection.byteLength + mip.bricks.byteLength
  return bytes
}

/** The builds of a key under way: how many, and what each of those still under way is told of the field one ends with — each holds
 *  its session, so it leaves as its build ends. */
interface UnderWay {
  live: number
  readonly lands: Set<(field: MeshField) => void>
}

/** Fields kept within `bound` bytes, the least recently used leaving first (`createCacheEntries`), and the builds under way.
 *  @internal Read by the tests (`fieldCache.fixture.ts`); the page holds one (`pageFieldCache`). */
export function createFieldCache(bound = FIELD_CACHE_BYTES) {
  const entries = createCacheEntries<MeshField>()
  const underWay = new Map<string, UnderWay>()
  /** A builder of `way` ended with `field` or none: the field kept and told the others a turn later, else the way gone with its last
   *  builder. */
  const ended = (key: string, way: UnderWay, field?: MeshField) => {
    if (underWay.get(key) !== way) return
    if (!field && --way.live > 0) return
    underWay.delete(key)
    if (!field) return
    entries.set(key, field, bytesOf(field))
    entries.evict(() => entries.bytes > bound)
    // One turn each: a session that throws stops none of the others.
    for (const land of way.lands) queueMicrotask(() => land(field))
    way.lands.clear()
  }
  const cache: FieldCache = {
    take: (key) => entries.touch(key),
    join(key, signal, landed) {
      if (signal.aborted) return () => {}
      let way = underWay.get(key)
      if (!way) underWay.set(key, (way = { live: 0, lands: new Set() }))
      way.live++
      if (landed) way.lands.add(landed)
      let over = false
      const offer: FieldOffer = (field) => {
        if (over) return
        over = true
        signal.removeEventListener('abort', gone)
        if (landed) way.lands.delete(landed)
        ended(key, way, field)
      }
      const gone = () => offer()
      signal.addEventListener('abort', gone, { once: true })
      return offer
    },
  }
  return Object.assign(cache, {
    /** @internal Read by fieldCacheShare.test.ts: the builds of `key` under way told of its field. */
    landing: (key: string) => underWay.get(key)?.lands.size ?? 0,
  })
}

/** The page's: every session's run-time fields read and fill it. */
export const pageFieldCache = createFieldCache()

/** The key of the field of `tree` built for a material `doubleSided` or not; none for a tree whose triangles have no digest. */
export const fieldKeyOf = ({ digest }: RayTracingTree, doubleSided: boolean) =>
  digest && `${doubleSided ? 'two' : 'one'}:${digest}`
