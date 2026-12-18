/**
 * THE PLACEMENTS WHOSE WORLD A CALL WROTE SINCE THE LAST UPLOAD.
 *
 * Every path that moves a root's world rewrites its rows (`movedRoot.ts`, `moveRootRows`), and
 * names it there, beside that write: its rank is listed once, and the rows' epoch raised
 * (`RunState.rowsEpoch`). The next image sends those worlds alone (`worldUpload.ts`, `take`); a host
 * walk, which names none, sends every one. The GPU cut says which poses moved, and its tree and the
 * imprints follow those. A cut made beside the running one is told none: its adoption takes the
 * running one's worlds, and the named ones go up to it with the frame's send
 * (`../prepare/cut.ts`, `adoptCut`).
 */
import type { ChangedRuns } from '../../geometry/residency/ranges.ts'

/** The ranks listed since the last take. */
export type MovedWorlds = ChangedRuns

/** Placement `rank`'s world was just written: listed once, the rows' epoch raised. */
export function noteWorldMoved(
  run: { movedWorlds: MovedWorlds; rowsEpoch?: number },
  rank: number,
) {
  run.movedWorlds.mark(rank)
  run.rowsEpoch = (run.rowsEpoch ?? 0) + 1
}
