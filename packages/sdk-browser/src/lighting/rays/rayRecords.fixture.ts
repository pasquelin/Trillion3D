// The runtime the ray records' tests read (`rayRecords.test.ts`, `rayRecordsShared.test.ts`): page
// records by packed rank, their pool slots by url, and those given up for good.
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'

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
