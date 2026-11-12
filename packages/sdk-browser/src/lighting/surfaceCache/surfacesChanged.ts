import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'

/** Whether the surfaces the cache captures changed beyond what its recaptures hear: their cards
 *  made again (`cards`), or a graph that reads a clock that moved since the view's last image
 *  (`clockMoves`) — not a paused world's, nor while a reference stands them —, whose pages are
 *  captured again. */
export const surfacesChanged = (rt: WebgpuPagesRuntime, cards: boolean) =>
  clockMoves(rt, rt.vis.graphsAnimated) || cards

/** What has landed so far that the cards follow (`landingFollow.ts`): the texture places the pages
 *  took — a tile served, a model's image copied where its tiles lie (`TileCounters.landed`) — and
 *  the streaming pages arrived. */
export const landedSoFar = (rt: Pick<WebgpuPagesRuntime, 'vis' | 'services'>) =>
  (rt.vis.textures?.residency.tally.landed() ?? 0) + rt.services.residency.arrivals
