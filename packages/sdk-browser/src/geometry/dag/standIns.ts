/**
 * THE STAND-INS A CUT NAMES (#1618): the distinct words its placements' `STAND_IN_WORD` hold — each
 * the rank of a merged mesh some instances of an assembly give way to, plus one, or
 * `STAND_IN_WAITING` —, listed in `work` for the cut's prepare (`shader/rootParentWgsl.ts`,
 * `noteStandIns`): a thread a stand-in proves it drawn in the very cut, or stamps the cut's serial
 * into the word before the list, and no group of the placement tree culls its instances whole in a
 * cut so stamped (`outsideGroupRootParent`). One word a merged cell given way to, not one a
 * placement: a prepare of a few hundred threads at most beside its own.
 *
 * The host keeps how many placements name each word (`PackedDag.standInsNamed`), made from the
 * packing's words at the first cut and after an append, followed by every write of a placement's
 * word (`runtime/runtimeOps.ts`, `writeRootParentWords`), and sends the list again only when it
 * changed. A list longer than its room is sent as none, its count past the room: every cut is then
 * stamped, no group culled whole — instances are each tested, never dropped.
 */
import { STAND_IN_FREE } from './frameTable.ts'
import type { PackedDag } from './types.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'

/** The stand-ins the list holds at most. */
export const STAND_IN_ROWS = 1024
/** Words of the region in `work`: the stamp, then the list (`dagWorkLayout`). */
export const STAND_IN_WORDS = 1 + STAND_IN_ROWS

type Named = Pick<PackedDag, 'worldCount' | 'parentNode' | 'standIn' | 'standInsNamed'> & {
  live?: { worlds: number }
}

/** The count of each word `packed`'s placements name, made from its words when it has none. */
function namedOf(packed: Named) {
  if (packed.standInsNamed) return packed.standInsNamed
  const named = { counts: new Map<number, number>(), sent: undefined as object | undefined }
  const words = packed.standIn,
    worlds = packed.live?.worlds ?? packed.worldCount
  if (words)
    for (let w = 0; w < worlds; w++)
      if (packed.parentNode?.[w] !== NO_INDEX) count(named.counts, words[w], 1)
  return (packed.standInsNamed = named)
}

/** `word` named `by` more times: a free word is no stand-in. */
function count(counts: Map<number, number>, word: number, by: number) {
  if (word === STAND_IN_FREE) return
  const held = (counts.get(word) ?? 0) + by
  if (held > 0) counts.set(word, held)
  else counts.delete(word)
}

/** A placement of `packed` names `after` where it named `before` (`STAND_IN_FREE` for none): the
 *  list is sent again at the next cut when that changes its words. */
export function nameStandIn(packed: Named, before: number, after: number) {
  if (before === after || !packed.standInsNamed) return
  const { counts } = packed.standInsNamed
  count(counts, before, -1)
  count(counts, after, 1)
  // The list's words changed: one no placement names any more, or one a placement names first.
  const left = before !== STAND_IN_FREE && !counts.has(before),
    came = after !== STAND_IN_FREE && counts.get(after) === 1
  if (left || came) packed.standInsNamed.sent = undefined
}

/** The words of `packed` counted again from its placements at the next cut: a packing appended in
 *  place named some. */
export const forgetStandIns = (packed: Named) => void (packed.standInsNamed = undefined)

/** The list's count for the cut's uniform (`standInCount`), the list sent to `send` — the words
 *  from its first — when it changed or `into`, the buffer that holds it, is another: past
 *  `STAND_IN_ROWS`, a count no list holds. */
export function sendStandIns(
  packed: Named,
  into: object,
  send: (words: Uint32Array<ArrayBuffer>) => void,
) {
  const named = namedOf(packed),
    { counts } = named
  if (counts.size > STAND_IN_ROWS) return STAND_IN_ROWS + 1
  if (named.sent !== into && counts.size) send(Uint32Array.from(counts.keys()))
  named.sent = into
  return counts.size
}
