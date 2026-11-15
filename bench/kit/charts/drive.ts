/**
 * A MOVER A PAGE DRIVES TO AND FRO (#1598): its way run, in metres, summed from each frame's world
 * seconds at the speed chosen — the frame's `delta`, none while the world's clock is paused —, never
 * read from the world's time: a new speed goes on from where the mover stands, where a run of
 * time × speed jumped it to another place, a jump a person reads as a ghost of the engine; a paused
 * world holds it. Where that run puts the mover on its way: from one end, a turn at each.
 */
import type { ChartWorld } from './chart.ts'

/** Where a way run of `run` metres puts a mover driven to and fro `reach` either side of its
 *  way's middle: from −reach at the start, a turn at each end. */
export function toAndFro(run: number, reach: number) {
  const along = run % (4 * reach)
  return along < 2 * reach ? along - reach : 3 * reach - along
}

/** The page's drive of `world`'s movers: `told` the way run ahead of each frame from its `start`
 *  on, at its `speed`, metres a world second, which the page's control writes. The frame hook is
 *  added at the first `start`: a proof that never calls it places the movers itself. */
export function wayRun(world: Pick<ChartWorld, 'beforeFrame'>, told: (run: number) => void) {
  let run = 0,
    hooked = false
  const drive = {
    speed: 0,
    start() {
      if (hooked) return
      hooked = true
      world.beforeFrame(({ delta }) => told((run += delta * drive.speed)))
    },
  }
  return drive
}
