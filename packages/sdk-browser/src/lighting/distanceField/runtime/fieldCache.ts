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
 * again after its device was lost no longer build again the fields of the triangles one before them built; and a build under way is
 * waited for, never run twice — two sessions opening on the same meshes at once, or two meshes of one. Bounded by bytes
 * (`FIELD_CACHE_BYTES`), the least recently used leaving first, never by a timer. It holds no GPU resource nor anything of a session:
 * no device's loss nor session's end touches it. While a session holds a field, the bytes are the session's, held either way: the
 * bound counts what the page keeps past the sessions.
 */

/** The bytes the kept fields may hold, page-wide, beside every world's own CPU total (`world.budget.cpu`), which is a world's: a quarter
 *  of a world's default (`DEFAULT_CACHED_BYTES`). A field is at most some 0.9 MB, its grid's bound (a tetrahedron of 20 m and one of
 *  100 m both weigh 924 792 bytes); one of 4 m 0.3 MB, of 1 m 16 KB, a box of 50 cm 1.5 KB: some seventy of the largest, hundreds of
 *  a room's, thousands of props. */
const FIELD_CACHE_BYTES = 64 * MIB

/** The fields kept, by `fieldKeyOf`, and those under way. */
export interface FieldCache {
  /** The field kept for `key`, marked used last; else, where a build of it is under way, its field once it ends — none where it ends
   *  without one —; none where neither. */
  take(key: string): MeshField | Promise<MeshField | undefined> | undefined
  /** A build of `key` under way: the asks of `key` wait for it (`take`) till the function answered is told its field, which is kept —
   *  the least recently used leaving while the bytes kept pass the bound —, or none; told none at once where `signal` aborts first.
   *  None where a build of `key` is already under way, or `signal` aborted. */
  building(key: string, signal: AbortSignal): ((field?: MeshField) => void) | undefined
}

/** The bytes `field` holds: its mips' tables and bricks. */
const bytesOf = ({ mips }: MeshField) => {
  let bytes = 0
  for (const mip of mips) bytes += mip.indirection.byteLength + mip.bricks.byteLength
  return bytes
}

/** Fields kept within `bound` bytes, the least recently used leaving first (`createCacheEntries`), and the builds under way.
 *  @internal Read by the tests (`fieldCache.fixture.ts`); the page holds one (`pageFieldCache`). */
export function createFieldCache(bound = FIELD_CACHE_BYTES): FieldCache {
  const entries = createCacheEntries<MeshField>()
  const underWay = new Map<string, Promise<MeshField | undefined>>()
  return {
    take: (key) => entries.touch(key) ?? underWay.get(key),
    building(key, signal) {
      if (underWay.has(key) || signal.aborted) return undefined
      let settle!: (field?: MeshField) => void
      const field = new Promise<MeshField | undefined>((done) => (settle = done))
      underWay.set(key, field)
      const end = (built?: MeshField) => {
        if (underWay.get(key) !== field) return
        underWay.delete(key)
        signal.removeEventListener('abort', gone)
        if (built) entries.set(key, built, bytesOf(built))
        entries.evict(() => entries.bytes > bound)
        settle(built)
      }
      const gone = () => end()
      signal.addEventListener('abort', gone, { once: true })
      return end
    },
  }
}

/** The page's: every session's run-time fields read and fill it. */
export const pageFieldCache = createFieldCache()

/** The key of the field of `tree` built for a material `doubleSided` or not; none for a tree whose triangles have no digest. */
export const fieldKeyOf = ({ digest }: RayTracingTree, doubleSided: boolean) =>
  digest && `${doubleSided ? 'two' : 'one'}:${digest}`
