import type { Engine } from '../../session/engine/types.ts'
import type { Waited } from '../../session/openWatch.ts'
import { familiesOnTheirWay } from '../../session/familyUse.ts'
import type { Held } from '../../session/frameFamilies.ts'
import type { PageBarrier } from '../../session/pageBarrier.ts'
import type { PreparedExplorer } from '../../session/prepare.ts'

type Streamer = PreparedExplorer['pageSources']['streamer']

/** The pages `streamer` reads, with those landed; nothing before it is made, nor at rest. */
export function pagesOnTheirWay(streamer: Pick<Streamer, 'stats'> | undefined): Waited[] {
  const stats = streamer?.stats()
  return stats?.loading ? [{ what: 'pages loading', done: stats.loaded }] : []
}

/** What is on its way to a session's images, for a load's report (`../../session/openWatch.ts`):
 *  its `engine`'s, the pages its `streamer` reads, the code of the families its frames draw with, a
 *  wait for its pages drawing behind the `barrier`. Starts nothing. */
export function sessionOnItsWay(
  engine: Pick<Engine, 'onItsWay'>,
  streamer: Pick<Streamer, 'stats'>,
  held: Held,
  barrier: Pick<PageBarrier, 'running'>,
) {
  const waits = engine.onItsWay().concat(pagesOnTheirWay(streamer))
  for (const what of familiesOnTheirWay(held)) waits.push({ what, done: 0 })
  if (barrier.running) waits.push({ what: 'the images of a wait for its pages', done: 0 })
  return waits
}
