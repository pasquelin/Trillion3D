import { createSparseInts } from '../cut/sparseInts.ts'
import { renumberSparse, type Renumbering } from '../../placement/ranks/rankMap.ts'
import type { PageRec } from '../selection/types.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import type { PageResidency, ResidencyChanges } from '../../gpu/core/selection.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

/**
 * WHAT THE CLUSTER RESIDENCY KNOWS OF EACH PACKED PAGE, held for the pages that carry something
 * alone: the residency flag the cut reads, and the flag of a page given up for good — its bytes
 * never come (`./clusterResidency.ts`, `refused`) —, sparse maps (`../cut/sparseInts.ts`), so
 * their size follows the resident and the refused instances, never the placements a scene repeats
 * its pages on. The pool slot each ADDRESS holds, which every instance of it reads, is the cache's
 * own (`slotWords`): read where it is true, never mirrored. An absent page holds no flag.
 */
export function createClusterPageState(
  recordOf: (page: number) => PageRec | undefined,
  pageCount: () => number,
  /** The pool slot, in words, `address` holds in the page cache, -1 none: the cache's truth. */
  slotWords: (address: string) => number,
) {
  const flags = createSparseInts(),
    refused = createSparseInts()
  return {
    /** The flags of the pages a compaction renumbered follow them (`../../placement/ranks/rankMap.ts`). */
    renumber(r: Renumbering) {
      renumberSparse(flags, r)
      renumberSparse(refused, r)
    },
    /** `page`'s residency flag, as the cut reads it. */
    residentFlag: (at: number) => flags.get(at),
    setResidentFlag: (at: number, value: number) => void flags.set(at, value),
    /** Whether `page` was given up for good, as the cut and the rays read it. */
    refusedFlag: (at: number) => refused.get(at),
    setRefusedFlag: (at: number, value: number) => void refused.set(at, value),
    /** The pool slot `page`'s address holds, -1 none: one slot serves every instance of it. */
    offsetOf(at: number) {
      const rec = recordOf(at)
      return rec ? slotWords(pageAddress(rec)) : -1
    },
    /** The resident pages: the instances in the pool, never the catalogue. */
    residentPages(): ResidencyChanges {
      const pages = new Int32Array(flags.size)
      let count = 0
      flags.forEach((key) => void (pages[count++] = key))
      return { pages, count }
    },
    /** The pages either flag is up for — resident, or given up for good —, each once: the changes
     *  a cut with nothing resident reads to reach the pool's state (`PageResidency`, both flags),
     *  those instances, never the catalogue. */
    flaggedPages(): ResidencyChanges {
      const pages = new Int32Array(flags.size + refused.size)
      let count = 0
      flags.forEach((key) => void (pages[count++] = key))
      refused.forEach((key) => {
        if (flags.get(key) === 0) pages[count++] = key
      })
      return { pages, count }
    },
    /** The flags as the cut reads them: joined, as a literal holding a getter is a dictionary. */
    residency: joined({
      get length() {
        return pageCount()
      },
      flag: (at: number) => flags.get(at),
      refused: (at: number) => refused.get(at),
    }) satisfies PageResidency,
  }
}
