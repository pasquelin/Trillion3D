import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { rootWorldBox, type WorldMemo } from '../../geometry/selection/rootWorld.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { touch, type Touched } from './reach.ts'

/**
 * WHAT CHANGED OF THE ROOTS THE CUBE CAPTURES SEE (`sceneSight.ts`): the roots the journal names
 * (`rootsRevision`, `writtenRank`) read again — a rank past the list, another session's, names none
 * of these —, the whole list where it changed or a write names no rank, and the roots that wear a
 * surface written, by the index of them made with the list. Each root is remembered by itself, not
 * by its rank: a compaction that moves the ranks moves no box, and a root removed touches its own box
 * alone. A root shown touches where it stands, one moved or hidden where it stood too.
 */

/** What the sight reads of a root (`ClusterRoot`). */
export interface SightRoot extends WorldMemo {
  parked?: boolean
  hidden?: boolean
  retired?: boolean
  left?: true
  worn?: { surface: PageSurface }
}

/** The box `root` stands in, none where it stands nowhere a capture sees. */
const placeOf = (root: SightRoot | undefined) =>
  !root || root.parked || root.hidden || root.retired || root.left ? undefined : rootWorldBox(root)

/** Where a root stood when last seen — `shown` false where nowhere —, and the whole read that saw
 *  it last. */
interface Place {
  readonly box: Float64Array
  shown: boolean
  read: number
}

/** What the sight last read of the roots: the list, its length and compactions, the journal's
 *  number, how many whole reads, where each root stood, and the roots wearing each surface. */
export interface RootsSeen {
  list: readonly SightRoot[] | undefined
  count: number
  ranks: number
  revision: number
  reads: number
  readonly places: Map<SightRoot, Place>
  readonly wearing: Map<PageSurface, SightRoot[]>
}

/** Nothing read yet. */
export const unseenRoots = (): RootsSeen => ({
  list: undefined,
  count: -1,
  ranks: NaN,
  revision: 0,
  reads: 0,
  places: new Map(),
  wearing: new Map(),
})

/** `root` seen again: where it does not stand where it stood, both places are touched. */
function seeRoot(seen: RootsSeen, root: SightRoot, t: Touched) {
  const now = placeOf(root)
  let place = seen.places.get(root)
  if (!place)
    seen.places.set(root, (place = { box: new Float64Array(BOX_VALUES), shown: false, read: 0 }))
  place.read = seen.reads
  let same = !!now === place.shown
  if (same && now) for (let k = 0; k < BOX_VALUES; k++) if (place.box[k] !== now[k]) same = false
  if (same) return
  if (place.shown) touch(t, place.box)
  if (now) {
    touch(t, now)
    place.box.set(now)
  }
  place.shown = !!now
}

/** Every root of `list` seen again, the index of the surfaces they wear made anew; those no longer
 *  in it touched where they stood and forgotten. */
function seeAll(seen: RootsSeen, list: readonly SightRoot[], t: Touched) {
  const read = ++seen.reads
  seen.wearing.clear()
  for (const root of list) {
    seeRoot(seen, root, t)
    const surface = root.worn?.surface
    if (!surface) continue
    const wearers = seen.wearing.get(surface)
    if (wearers) wearers.push(root)
    else seen.wearing.set(surface, [root])
  }
  for (const [root, place] of seen.places) {
    if (place.read === read) continue
    if (place.shown) touch(t, place.box)
    seen.places.delete(root)
  }
}

/** The roots of `list` seen since the last look, by the ranks the journal names where it can. */
export function seeRoots(seen: RootsSeen, list: readonly SightRoot[], ranks: number, t: Touched) {
  const from = seen.revision
  const to = (seen.revision = rootsRevision())
  const reshaped = list !== seen.list || list.length !== seen.count || ranks !== seen.ranks
  seen.list = list
  seen.count = list.length
  seen.ranks = ranks
  if (reshaped || to - from > list.length) return seeAll(seen, list, t)
  for (let write = from; write < to; write++)
    if (writtenRank(write) < 0) return seeAll(seen, list, t)
  for (let write = from; write < to; write++) {
    const rank = writtenRank(write)
    if (rank < list.length) seeRoot(seen, list[rank], t)
  }
}

/** The roots that wear a surface of `written` (`RootsSeen.wearing`), where they stand, touched; the
 *  journal emptied. */
export function seeSurfaces(seen: RootsSeen, written: Set<PageSurface>, t: Touched) {
  for (const surface of written)
    for (const root of seen.wearing.get(surface) ?? []) {
      const box = placeOf(root)
      if (box) touch(t, box)
    }
  written.clear()
}
