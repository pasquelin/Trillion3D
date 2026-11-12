// The plays of a repeated run (`../run.ts`), each in a process of its own: the machine measured by
// the first play alone, the CPU profiled in the last alone, and a play that ran a segment slow while
// the others did not (`../report/slowPlays.ts`) played again in its place.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import {
  slowSegments,
  worstPlay,
  type SlowCandidate,
  type SlowSegment,
} from '../report/slowPlays.ts'

/** The most plays played again for a slow segment. */
const MAX_REPLAYS = 2

/** Plays `repeat` plays through `play`, each given its index and its command line, then plays
 *  again, `MAX_REPLAYS` times at most, the play with the most slow segments (`worstPlay`), its new
 *  play in its place. `args`, the run's own (`--cpu-profile` left out), go to every play but
 *  `--recalibrate`, to the first alone and never to a replay — the machine is measured once a run,
 *  the other plays read what it kept —; `--cpu-profile` goes to the last when `profiled`: the
 *  others' timings stand without the profiler's cost. The plays, and the slow segments of those
 *  played again. */
export async function repeatPlays<Play extends SlowCandidate>(
  args: readonly string[],
  { repeat, profiled }: { repeat: number; profiled: boolean },
  play: (k: number, args: string[]) => Promise<Play>,
) {
  const argsOf = (k: number, replay: boolean) => [
    ...(k || replay ? args.filter((arg) => arg !== '--recalibrate') : args),
    ...(profiled && k === repeat - 1 ? ['--cpu-profile'] : []),
  ]
  const plays: Play[] = []
  for (let k = 0; k < repeat; k++) plays.push(await play(k, argsOf(k, false)))
  const replayed: SlowSegment[] = []
  for (let replays = 0; replays < MAX_REPLAYS; replays++) {
    const slow = slowSegments(plays)
    const worst = worstPlay(slow)
    if (worst === null) break
    appendAll(
      replayed,
      slow.filter((one) => one.play === worst),
    )
    console.error(`[bench] play ${worst + 1} ran a segment slow: played again`)
    plays[worst] = await play(worst, argsOf(worst, true))
  }
  return { plays, replayed }
}
