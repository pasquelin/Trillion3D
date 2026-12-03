// A frame's allocations, counted: runs of a frame, warm, till one runs as a running world's do.
import { allocatedOver } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'

/** The frames a run measures. */
export const FRAMES = 20_000
/** Frames run first, till the frame's code is the optimised one a running world runs. */
const WARM = 100_000
/** Runs of `FRAMES` measured at most, the first that allocates nothing ending them. */
const TRIES = 5

/** Runs `frame` warm, then in runs of `FRAMES` till one grows the heap by less than `perFrame` bytes a
 *  frame with no collection ('none'); the runs' account. */
export async function settledRuns(frame: () => void, perFrame = 16) {
  for (let k = 0; k < WARM; k++) frame()
  // Runs of the frames until one runs as a running world's do, its code optimised: on a loaded
  // machine the optimiser, on a thread of its own, may land after the warm-up.
  const runs: string[] = []
  for (let run = 0; run < TRIES && !runs.at(-1)?.startsWith('none'); run++) {
    const { grown, collections } = await allocatedOver(frame, FRAMES)
    runs.push(
      `${grown < perFrame * FRAMES && !collections ? 'none' : 'some'}: ${grown} B, ${collections} gc`,
    )
  }
  return runs
}
