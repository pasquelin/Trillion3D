import { rowFadeGroup, rowRandom } from '../../../placement/rows/rows.ts'
import { boundsCentre } from '../../../frame/render/offsetReach.ts'
import { copyFadesOf } from '../../../frame/render/placementTables.ts'
import { families } from '../../../session/host/families.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../../geometry/selection/types.ts'
import type { TracedCopyReader } from './sceneCopyWgsl.ts'

/** A copy's centre. */
const centre = new Float64Array(3)

/** The reader of each runtime: one for the runtime's life. */
const readers = new WeakMap<WebgpuPagesRuntime, TracedCopyReader<ClusterRoot<PageRec>>>()

/**
 * THE COPY WORDS OF A PLACEMENT, as the scene trace's any-hit test and the path tracer's trace read
 * them (`SCENE_COPY_WGSL`, `sceneCopyWgsl.ts`): the random number and the fade group's word its row carries
 * (`PlacementRows.instanceData`, the group's word in the session's table, `copyFadesOf`) and the
 * centre of its bounds, its fade measured to it as the raster's record gives it
 * (`../../../geometry/clusters/placementInfo.ts`). They stand while the fades' table and the
 * copies' data stand (`copiesEpoch`, `copyData.ts`): its stamp.
 */
export function sceneCopiesOf(rt: WebgpuPagesRuntime): TracedCopyReader<ClusterRoot<PageRec>> {
  const known = readers.get(rt)
  if (known) return known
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
    if (fade) boundsCentre(root, centre)
    for (let a = 0; a < 3; a++) floats[at + 2 + a] = fade ? centre[a]! : 0
  }
  const stamp: unknown[] = [undefined, 0]
  const reader = Object.defineProperty(read, 'stamp', {
    get: () => {
      fades = copyFadesOf(rt)
      stamp[0] = fades
      stamp[1] = families.modelCopies.get()?.copiesEpoch() ?? 0
      return stamp
    },
  }) as TracedCopyReader<ClusterRoot<PageRec>>
  readers.set(rt, reader)
  return reader
}
