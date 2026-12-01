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
 * again after its device was lost no longer build again the fields of the triangles one before them built. Bounded by bytes
 * (`FIELD_CACHE_BYTES`), the least recently used leaving first, never by a timer. It holds no GPU resource nor anything of a session:
 * no device's loss nor session's end touches it.
 */

/** The bytes the kept fields may hold: those of the bricks an atlas holds at its defaults (`meshFieldBrickAtlasSize` 128 × 128 ×
 *  `meshFieldBrickAtlasDepth` 32 bricks of 512 bytes), what one world's fields fill on its device at most. */
const FIELD_CACHE_BYTES = 256 * MIB

/** The fields kept, by `fieldKeyOf`. */
export interface FieldCache {
  /** The field kept for `key`, marked used last; none where none is. */
  take(key: string): MeshField | undefined
  /** `field`, built for `key`, kept; the least recently used leave while the bytes kept pass the bound. */
  keep(key: string, field: MeshField): void
}

/** The bytes `field` holds: its mips' tables and bricks. */
const bytesOf = ({ mips }: MeshField) => {
  let bytes = 0
  for (const mip of mips) bytes += mip.indirection.byteLength + mip.bricks.byteLength
  return bytes
}

/** Fields kept within `bound` bytes, the least recently used leaving first (`createCacheEntries`).
 *  @internal Read by fieldCache.test.ts; the page holds one (`pageFieldCache`). */
export function createFieldCache(bound = FIELD_CACHE_BYTES): FieldCache {
  const entries = createCacheEntries<MeshField>()
  return {
    take: (key) => entries.touch(key),
    keep(key, field) {
      entries.set(key, field, bytesOf(field))
      entries.evict(() => entries.bytes > bound)
    },
  }
}

/** The page's: every session's run-time fields read and fill it. */
export const pageFieldCache = createFieldCache()

/** The key of the field of `tree` built for a material `doubleSided` or not; none for a tree whose triangles have no digest. */
export const fieldKeyOf = ({ digest }: RayTracingTree, doubleSided: boolean) =>
  digest && `${doubleSided ? 'two' : 'one'}:${digest}`
