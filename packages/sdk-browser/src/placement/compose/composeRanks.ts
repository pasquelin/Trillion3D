/**
 * THE COMPOSITION AT A COMPACTION OF THE SESSION'S RANKS (`../ranks/rankMap.ts`), between two
 * images, while the old ranks stand. Every table by root follows the roots' renumbering in place —
 * each root's parent slot and local matrix, in doubles and as the GPU reads them —, the room the
 * roots let go leave at the end composes none, and the count is the roots that stay of those the
 * state held: the composition goes on over the same links, never unlinked nor made again
 * (`composeState`, which lets a shorter list go). The lists that name a root follow it: the
 * composed roots, those each slot linked, the roots still to compose and the leaves still owed; the
 * lists made of them are made again at their next read (`slotRanks`, the tree's groups). A root
 * composed reads its world at its new rank: its view, made plain while the old ranks stand, is
 * composed again under its new one (`installComposedWorld`). The GPU's tables are laid out for the
 * roots that stay at the next frame, the links sent whole and every composed root composed again,
 * as at a growth (`growComposeState`). The slots and the readers, which name no root, stand.
 * O(roots + links), once a compaction.
 */
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { PACKED_MATRIX_WORDS } from '../../../../math/src/float/splitDouble.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  compactRuns,
  holdRanks,
  keptBefore,
  renumberMarks,
  renumberRanks,
  type Renumbering,
} from '../ranks/rankMap.ts'
import { plainAgain } from './composeOnRead.ts'
import type { ComposeState } from './gpuComposeState.ts'
import { installComposedWorld } from './gpuComposeWorld.ts'

/** The views composed at the ranks before, plain again while the tables still name them, each
 *  with the root it is the world of: composed again at its new rank once the tables follow. */
function plainViews(rt: WebgpuPagesRuntime, state: ComposeState, r: Renumbering) {
  const held: { rank: number; root: WebgpuPagesRuntime['layout']['selectionRoots'][number] }[] = []
  for (const [old, view] of state.views) {
    plainAgain(view, state)
    const rank = r.of(old)
    if (rank >= 0) held.push({ rank, root: rt.layout.selectionRoots[old] })
  }
  state.views.clear()
  return held
}

/** `state` at the roots `r` keeps (see the module's note). */
function renumberCompose(rt: WebgpuPagesRuntime, state: ComposeState, r: Renumbering) {
  const views = plainViews(rt, state, r),
    held = state.roots,
    count = keptBefore(r, held)
  compactRuns(state.parentOf, r)
  state.parentOf.fill(NO_INDEX, count, held)
  compactRuns(state.locals, r, PACKED_MATRIX_WORDS)
  compactRuns(state.localMats, r, MATRIX_VALUES)
  state.roots = count
  state.rankList.renumber(r.of)
  for (const ranks of state.ranksOf) ranks.length = renumberRanks(ranks, r)
  state.linked.clear()
  state.groups = undefined
  for (const list of [state.composed, state.owed.leaves])
    if (!list.whole) renumberMarks(list.ranks, r)
  state.gpu?.dispose()
  state.gpu = undefined
  for (const { rank, root } of views) installComposedWorld(rt, rank, root)
}

/** The composition of `rt` follows every compaction of its ranks (see the module's note). */
export function holdComposeRanks(rt: WebgpuPagesRuntime) {
  holdRanks(rt.layout, 'compose', ({ roots }) => {
    if (rt.compose && roots.kept < roots.before) renumberCompose(rt, rt.compose, roots)
  })
}
