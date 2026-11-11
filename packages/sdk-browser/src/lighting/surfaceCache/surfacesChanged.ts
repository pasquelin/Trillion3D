import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'

/** Whether the surfaces the cache captures changed beyond what its recaptures hear: their cards
 *  made again (`cards`), or a graph that reads a clock that moved since the view's last image
 *  (`clockMoves`) — not a paused world's, nor while a reference stands them —, whose pages are
 *  captured again. */
export const surfacesChanged = (rt: WebgpuPagesRuntime, cards: boolean) =>
  clockMoves(rt, rt.vis.graphsAnimated) || cards
