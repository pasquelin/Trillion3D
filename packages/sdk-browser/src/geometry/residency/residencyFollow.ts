import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import type { PackedInstances } from '../rows/instances.ts'

type FollowerOptions = {
  /** Packed ranks by pool address: read live, as pages join in place. */
  table: { readonly instances: Pick<PackedInstances, 'eachPrimitive'> }
  getCache: () => Pick<GpuPageCache, 'drainResidencyChanges'> | undefined
  /** Each primitive page at an address that arrived, left or moved, with its slot in words: by its
   *  least packed rank, never once a placement. */
  onOffsetChange?: (page: number, offset: number) => void
}

/**
 * Names the primitive pages whose address arrived, left or moved in the cache — every address,
 * transparent keys included —, from the cache's residency log alone
 * (`../pages/pool/residencyLog.ts`): one entry a key, its last place. The slot itself is read on
 * the cache, where it is true (`../rows/page/pageState.ts`, `offsetOf`): nothing is mirrored, so nothing
 * can drift and nothing is rebuilt.
 */
export function createResidencyFollower(options: FollowerOptions) {
  const { table, getCache } = options
  const residencyKeys: string[] = [],
    residencySlots: number[] = []
  let dirty = true
  let offset = -1
  const named = (page: number) => options.onOffsetChange?.(page, offset)

  const sync = () => {
    const cache = getCache()
    if (!cache) return
    residencyKeys.length = 0
    residencySlots.length = 0
    cache.drainResidencyChanges(residencyKeys, residencySlots)
    if (residencyKeys.length) dirty = true
    for (let c = 0; c < residencyKeys.length; c++) {
      offset = residencySlots[c]
      table.instances.eachPrimitive(residencyKeys[c], named)
    }
  }

  return joined({
    sync,
    get dirty() {
      return dirty
    },
    set dirty(value: boolean) {
      dirty = value
    },
  })
}
