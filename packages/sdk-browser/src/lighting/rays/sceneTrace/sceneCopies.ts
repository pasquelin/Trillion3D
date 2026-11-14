import { rowCopyCentre, rowFadeGroup, rowRandom } from '../../../placement/rows/rows.ts'
import { copyFadesOf } from '../../../frame/render/placementTables.ts'
import { copyMovesSince, letCopyMovesGo } from '../../../placement/copyMoves.ts'
import { holdRanks } from '../../../placement/ranks/rankMap.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../../geometry/selection/types.ts'
import type { TracedCopyReader } from './sceneCopyWgsl.ts'

/** A copy's centre. */
const centre = new Float64Array(3)

/** The reader of each runtime: one for the runtime's life. */
const readers = new WeakMap<WebgpuPagesRuntime, TracedCopyReader<ClusterRoot<PageRec>>>()

/**
 * THE COPY WORDS OF A PLACEMENT, as the scene trace's any-hit test and the path tracer's trace read
 * them (`SCENE_COPY_WGSL`, `sceneCopyWgsl.ts`): the random number and the fade group's word its row
 * carries (`PlacementRows.instanceData`, the group's word in the session's table, `copyFadesOf`) and
 * the centre of the whole copy, which its fade is measured to as the raster's record gives it
 * (`rowCopyCentre`, `../../../geometry/clusters/placementInfo.ts`). They stand while the fades' table stands (its stamp), but for the ranks the session
 * noted moved (`WebgpuVisState.copyMoves`), which the writer reads from its mark; a compaction of the ranks lets the notes go
 * (`letCopyMovesGo`), and the writer writes every placement's words at its new rank.
 */
export function sceneCopiesOf(rt: WebgpuPagesRuntime): TracedCopyReader<ClusterRoot<PageRec>> {
  const known = readers.get(rt)
  if (known) return known
  holdRanks(rt.layout, 'copyMoves', () => letCopyMovesGo(rt.vis.copyMoves))
  let fades: Uint32Array | undefined
  const read = (
    root: ClusterRoot<PageRec>,
    words: Uint32Array,
    floats: Float32Array,
    at: number,
  ) => {
    const row = root.placement,
      fade = fades?.[rowFadeGroup(row)] ?? 0
    floats[at] = rowRandom(row)
    words[at + 1] = fade
    if (fade) rowCopyCentre(row, centre)
    for (let a = 0; a < 3; a++) floats[at + 2 + a] = fade ? centre[a]! : 0
  }
  const stamp: unknown[] = [undefined]
  const reader = Object.defineProperty(
    Object.assign(read, { moved: (mark: number) => copyMovesSince(rt.vis.copyMoves, mark) }),
    'stamp',
    {
      get: () => {
        fades = copyFadesOf(rt)
        stamp[0] = fades
        return stamp
      },
    },
  ) as TracedCopyReader<ClusterRoot<PageRec>>
  readers.set(rt, reader)
  return reader
}
