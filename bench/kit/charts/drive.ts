/**
 * A MOVER A PAGE DRIVES TO AND FRO (#1598): its way run, in metres, summed from each frame's world
 * seconds at the speed chosen — the frame's `delta`, none while the world's clock is paused —, never
 * read from the world's time: a new speed goes on from where the mover stands, where a run of
 * time × speed jumped it to another place, a jump a person reads as a ghost of the engine; a paused
 * world holds it, its pose not written again. Where that run puts the mover on its way: from one
 * end, a turn at each.
 */
import type { Value } from '../controls.ts'
import { turned, type ChartWorld } from './chart.ts'
import { stand } from './ghost.ts'
import { switchPasses } from './room.ts'

/** Where a way run of `run` metres puts a mover driven to and fro `reach` either side of its
 *  way's middle: from −reach at the start, a turn at each end. */
export function toAndFro(run: number, reach: number) {
  const along = run % (4 * reach)
  return along < 2 * reach ? along - reach : 3 * reach - along
}

/** The page's drive of `world`'s movers: `told` the way run ahead of each frame from its `start`
 *  on, at its `speed`, metres a world second, which the page's control writes — the first frame's
 *  always, then each that changes it: a paused clock or a speed of 0 writes no pose, and the engine
 *  may hold the image. The frame hook is added at the first `start`: a proof that never calls it
 *  places the movers itself. */
export function wayRun(world: Pick<ChartWorld, 'beforeFrame'>, told: (run: number) => void) {
  // The run summed, and the run last told: none before the first frame.
  let run = 0,
    toldRun = NaN,
    hooked = false
  const drive = {
    speed: 0,
    start() {
      if (hooked) return
      hooked = true
      world.beforeFrame(({ delta }) => {
        run += delta * drive.speed
        if (run === toldRun) return
        told((toldRun = run))
      })
    },
  }
  return drive
}

/** A page's change of a driven chart's panel (`GhostDressed.onChange`): the drive's speed, the
 *  world's clock paused or frozen (`stand`), the shadows of `lights` and the passes switched
 *  (`switchPasses`), and the drive started from the first change on — a proof that never calls this
 *  places the movers itself. */
export function drivenChange(
  world: ChartWorld,
  drive: ReturnType<typeof wayRun>,
  lights: readonly { castShadow: boolean }[],
  values: Readonly<Record<string, Value>>,
  key?: string,
) {
  if (turned(key, 'speed')) drive.speed = Number(values.speed)
  if (turned(key, 'pause', 'freeze')) stand(world, values)
  switchPasses(world, lights, values, key)
  drive.start()
}
