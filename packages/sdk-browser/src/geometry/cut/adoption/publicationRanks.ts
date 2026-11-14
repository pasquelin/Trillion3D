/**
 * THE PUBLICATION AT A COMPACTION OF THE SESSION'S RANKS (`../../../placement/ranks/rankMap.ts`),
 * between two images, while the old ranks and bases still stand. Every view's differences first let
 * the pages of the roots let go leave — the main view's, a persistent one's, a capture's under way —,
 * as any page leaves a cut: the asked ones through the closure,
 * the sets and the pending pages (`publishCut`), the drawn ones through the sets — no count is left
 * on a page of none. Then the closure, the pending pages, the differences — the lists they write
 * their records and packed ranks into, every view's `desired` and a persistent view's `shown`, with
 * them — and the main view's `shown`, a copy of its drawn difference's, take their new packed ranks
 * in place. Renumbered, never reset: no page that stays leaves, nothing is unpinned, no hole opens in
 * the image, and the next readback naming the same pages at their new ranks is held. The readbacks
 * every view adopted name the ranks before: let go, never applied — the streaming reads none of
 * them (`viewReadbacks`) until a view adopts its next. O(what the cuts hold), once a compaction.
 */
import { publishCut, type Publication } from './publicationAdopt.ts'
import { viewGroup, type ViewCut } from '../../../frame/backend/state/view.ts'
import {
  keptRanks,
  renumberRanks,
  type RankMap,
  type Renumbering,
} from '../../../placement/ranks/rankMap.ts'

/** The pages `r` lets go leave `cut`'s differences, published as a readback's difference is. */
function leaveLetGo(p: Publication, cut: ViewCut, r: Renumbering) {
  const asked = keptRanks(cut.asked.ids, cut.asked.count, r)
  if (asked) {
    cut.asked.apply(asked)
    publishCut(p, cut.asked)
  }
  const drawn = keptRanks(cut.drawn.ids, cut.drawn.count, r)
  if (drawn) {
    cut.drawn.apply(drawn)
    p.residencySets.applyDrawn(cut.drawn)
  }
}

/** The publication follows `map` (see the module's note). */
export function renumberPublication(p: Publication, map: RankMap) {
  const { views } = p.rt
  // The drawn view's too: a capture's, which is neither the main one nor a persistent one.
  const drawn = new Set([views.main, ...views.persistent, views.active]),
    cuts = [...drawn].flatMap(({ cut }) => (cut ? [cut] : []))
  for (const cut of cuts) leaveLetGo(p, cut, map.packed)
  p.closure.renumber(map)
  p.cutPending.renumber(map.packed)
  for (const cut of cuts) {
    cut.asked.renumber(map.packed)
    cut.drawn.renumber(map.packed)
    cut.adopted = undefined
  }
  const { shown, shownPacked } = viewGroup(p.rt, views.main, 'run')
  shownPacked.count = renumberRanks(shownPacked.ids, map.packed, shownPacked.count, shown)
}
