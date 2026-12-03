import { noteWorldMoved } from '../../frame/render/movedWorlds.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * The roots a growth `added` behind rank `first`, announced to the next image: placed by rows —
 * every root a growth brings is —, their worlds are the rows' (`updateWebgpuPlacements` wrote
 * them), named and sent alone, the scene's shape kept: no host walk, O(roots added).
 */
export function announceGrowth(
  rt: Pick<WebgpuPagesRuntime, 'run'>,
  added: readonly unknown[],
  first: number,
) {
  for (let k = 0; k < added.length; k++) noteWorldMoved(rt.run, first + k)
  rt.run.gate.engineMovedInPlace(CAUSE.placementsGrown)
}
