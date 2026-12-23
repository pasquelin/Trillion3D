// Whether anything may cast into the shadow maps: the gate no set of them is made past
// (`castingLights`, `pagedShadowPlan.ts`).
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { isWorldRoot } from '../../../../geometry/dag/worlds/worldLinks.ts'
import {
  ANY_RANK,
  rootsRevision,
  writtenRank,
} from '../../../../geometry/selection/rootsRevision.ts'
import { SHADOWLESS_ROOT } from '../../../../visibility/shader/castingMark.ts'

type Roots = WebgpuPagesRuntime['layout']['selectionRoots']

/** What `castsIntoMaps` read last of a runtime's roots: at which revision (`rootsRevision`), which
 *  list and how many roots it held, and the rank of the caster found, -1 none. */
type CastersRead = { revision: number; roots: Roots; count: number; caster: number }
const castersRead = new WeakMap<object, CastersRead>()

/** Whether root `rank` of `roots` may cast into the shadow maps: in the scene (not parked) and not
 *  marked shadowless (`castShadow = false`), an HLOD actor always (its rows say it). */
export function rootCasts(roots: Readonly<Roots>, rank: number) {
  const root = roots[rank]
  if (!root || root.parked) return false
  return isWorldRoot(root) || ((root.mark ?? 0) & SHADOWLESS_ROOT) === 0
}

/** The first root of `roots` from rank `from` on that casts, -1 none. */
function firstCaster(roots: Roots, from: number) {
  for (let rank = from; rank < roots.length; rank++) if (rootCasts(roots, rank)) return rank
  return -1
}

/** Where none cast at `read`: a root written since (`writtenRank`) that casts now, else one added
 *  past `read.count`; every root read where a write named none, or one no longer kept. */
function casterSince(roots: Roots, read: CastersRead, revision: number) {
  for (let write = read.revision; write < revision; write++) {
    const rank = writtenRank(write)
    if (rank === ANY_RANK) return firstCaster(roots, 0)
    if (rootCasts(roots, rank)) return rank
  }
  return firstCaster(roots, read.count)
}

/**
 * Whether anything may cast into the shadow maps: a root of the cut that casts (`rootCasts`). None
 * — every mesh says `castShadow = false`, or none is in the scene yet —, the maps would hold no
 * caster: no set is made for them (`castingLights`). Read again only once a root may read otherwise
 * (`rootsRevision`) or the roots changed: the caster found last looked at again, every root only
 * once it stopped casting; where none cast, only the roots written or added since.
 */
export function castsIntoMaps(rt: Pick<WebgpuPagesRuntime, 'layout'>) {
  const roots = rt.layout.selectionRoots,
    revision = rootsRevision()
  const read = castersRead.get(rt)
  const same = read?.roots === roots
  if (same && read.revision === revision && read.count === roots.length) return read.caster >= 0
  const caster =
    same && rootCasts(roots, read.caster)
      ? read.caster
      : same && read.caster < 0
        ? casterSince(roots, read, revision)
        : firstCaster(roots, 0)
  // The record held is written in place: a revision moving every frame makes none.
  if (!read) castersRead.set(rt, { revision, roots, count: roots.length, caster })
  else {
    read.revision = revision
    read.roots = roots
    read.count = roots.length
    read.caster = caster
  }
  return caster >= 0
}
