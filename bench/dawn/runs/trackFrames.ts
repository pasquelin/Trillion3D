// The frames of a segment that captures along the way — a parity path's shots, a ghost plan's
// frames (`shots.ts`) —: the frames played in order, each posed ahead of its own, with a capture
// taken straight after each frame asked for.
import { runFrames, type BenchClock, type FrameRecord, type FrameRig } from '../capture/frames.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** Plays `count` frames, `before(i)` ahead of frame `i`; after each frame of `shots`, `shoot(i)`
 *  runs, between two frames and in none's window. Resolves to the frames and the shots. `play`
 *  draws the frames of one stretch (`runFrames`). */
export async function runShots<Shot>(
  rig: FrameRig,
  clock: BenchClock,
  count: number,
  shots: readonly number[],
  before: (i: number) => void,
  shoot: (i: number) => Promise<Shot>,
  play: typeof runFrames = runFrames,
) {
  const frames: FrameRecord[] = []
  const taken: Shot[] = []
  const wanted = new Set(shots)
  const stops = [...new Set([...wanted, count - 1])].sort((a, b) => a - b)
  let from = 0
  for (const stop of stops) {
    appendAll(frames, await play(rig, clock, stop - from + 1, (i) => before(from + i)))
    if (wanted.has(stop)) taken.push(await shoot(stop))
    from = stop + 1
  }
  return { frames, shots: taken }
}
