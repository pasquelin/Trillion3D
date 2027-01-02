// The runtime the ray records' tests read (`rayRecords.test.ts`, `rayRecordsShared.test.ts`): page
// records by packed rank, their pool slots by url, and those given up for good; and the cut's tables
// they read.
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
import type { CutTables } from '../../geometry/dag/cut/cutReaders.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'

/** A runtime of the packed pages `recs`, placed from ranks `bases`: a page's slot is `slots`' of its
 *  url, none past it; one in `refused` is given up for good. */
export function recordsRuntime(
  recs: readonly { url: string }[],
  slots: ReadonlyMap<string, number>,
  bases: number[],
  refused: ReadonlySet<string> = new Set(),
) {
  return {
    layout: {
      recordOf: (page: number) => recs[page],
      clusters: {
        offsetOf: (page: number) => slots.get(recs[page]?.url ?? '') ?? -1,
        refusedFlag: (page: number) => +refused.has(recs[page]?.url ?? ''),
      },
      placement: { baseOfRoot: bases, packedCount: recs.length },
      packedPages: recs,
    },
    vis: { geometryBlocks: new Map() },
  } as unknown as WebgpuPagesCore
}

/** The cut's tables the records read (`RayRecords.sync`): each placement's page links, the first
 *  placement of each share, each placement's residency and cluster record shifts — as many words
 *  (`>>> 0`) — and the cluster records the packing holds room for; no view, no placement tree. */
export function recordTables(
  cutLinks: readonly { pageBase: number; pageCount: number; structure?: unknown }[],
  shares: readonly number[],
  shifts: { record: readonly number[]; info: readonly number[] },
  infoCount: number,
) {
  return {
    views: undefined,
    treeRoot: NO_INDEX,
    placements: cutLinks.length,
    cutLinks,
    shares,
    recordShift: Uint32Array.from(shifts.record, (k) => k >>> 0),
    infoCount,
    infoShift: Uint32Array.from(shifts.info, (k) => k >>> 0),
  } as unknown as CutTables
}
