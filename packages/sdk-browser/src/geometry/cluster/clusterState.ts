import type { PageRec } from '../selection/types.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { castsIntoMaps } from '../../materials/surface/transparentShadow.ts'
import { flatInstances, type PackedInstances } from '../rows/instances.ts'
import { createClusterJournal } from './journal.ts'
import { createClusterPageState } from './pageState.ts'
import { createPlacementInfo } from './placementInfo.ts'
import { createResidentSurfaces } from './surfaces.ts'

/** What the cluster residency keeps of a session's packed pages (`createClusterState`). */
export type ClusterState = ReturnType<typeof createClusterState>

/** The pages that may cast a shadow: the opaque ones and the frosted blended ones, a blended surface's shadow being
 *  otherwise its object's (`castsIntoMaps`, `../../materials/surface/transparentShadow.ts`). */
export const shadowCasterCount = (clusters: ClusterState) => clusters.casterCount

/** Each of `packedPages`' residency flag and its address's pool slot, of `slotWords`
 *  (`./pageState.ts`). */
const pageFlagsOf = (
  packedPages: PageList,
  instances: PackedInstances,
  slotWords: (address: string) => number,
) =>
  createClusterPageState(
    createPageCatalogue(packedPages).recordOf,
    () => packedPages.length,
    slotWords,
    instances,
  )

/**
 * The residency of the clusters the cut draws, held once a page of a primitive, whatever its
 * placements — they share its bytes, its slot and its cluster record —, at the rank that names it
 * for them all (`PackedInstances.own`): which packed page is in its pool slot and has its
 * cluster record written (`./clusterResidency.ts`), the log of the pages named since the last
 * pass (`./journal.ts`) and the packed ranks of each pool address. Nothing here is a row of a
 * table of drawn clusters: a drawn cluster is a record the GPU's cut writes the frame it cuts
 * (`../dag/visible/layout.ts`), and what it needs of its page is the page's cluster record.
 */
export function createClusterState(
  packedPages: PageList,
  /** Packed ranks by pool ADDRESS, the key the cache names when a slot moves: the layout's, per
   *  primitive page (`../rows/instances.ts`); made here over a flat list built without one. */
  instances: PackedInstances = flatInstances(packedPages),
  /** The pool slot, in words, an address holds in the page cache, -1 none (`./pageState.ts`). */
  slotWords: (address: string) => number,
) {
  const journal = createClusterJournal()
  const flags = pageFlagsOf(packedPages, instances, slotWords)
  // Each member by name, never a spread: a spread reads an accessor once and keeps that value.
  const state = {
    /** Pages named by the cache and those whose residency flag just flipped (`./journal.ts`). */
    residencyChanges: journal.residencyChanges,
    noteResidencyChange: journal.noteResidencyChange,
    clearResidencyChanges: journal.clearResidencyChanges,
    touched: journal.touched,
    touchPage: (page: number) => journal.touchPage(instances.own(page)),
    touchRevision: journal.touchRevision,
    watchTouched: journal.watchTouched,
    clearTouched: journal.clearTouched,
    rewritten: journal.rewritten,
    rewritePage: (page: number, rec: PageRec) => journal.rewritePage(instances.own(page), rec),
    instances,
    recordOf: flags.recordOf,
    /** A record's packed ranks all share its pool address: the address's first rank names it. A
     *  caller that needs ONE instance's rank uses the packed list the cut publishes, never this. */
    pageIndexOf: (rec: PageRec) => instances.first(pageAddress(rec)),
    /** Each page's residency flag and its address's pool slot (`./pageState.ts`). */
    residentFlag: flags.residentFlag,
    setResidentFlag: flags.setResidentFlag,
    /** Whether each page was given up for good — its bytes never come —, beside its residency. */
    refusedFlag: flags.refusedFlag,
    setRefusedFlag: flags.setRefusedFlag,
    offsetOf: flags.offsetOf,
    residentPages: flags.residentPages,
    flaggedPages: flags.flaggedPages,
    residency: flags.residency,
    /** Age of what the cluster records hold of the surfaces: advanced when a surface's record or the
     *  atlases' headers changed since (`../../frame/render/render.ts`), the records of every resident
     *  cluster are written again. */
    infoEpoch: 1,
    /** The opaque pages the cut may draw, once a placement: resident, and their records written. */
    candidateCount: 0,
    /** The pages the shadow maps may draw, once a placement: resident, their records written (`castsIntoMaps`). */
    casterCount: 0,
    /** The surfaces the opaque clusters whose records are written wear (`./surfaces.ts`): those the
     *  visibility buffer shades; a frosted blended record, written for the shadow maps, is not counted. */
    surfaces: createResidentSurfaces(),
    /** The placements' records, which a cluster is decoded with (`./placementInfo.ts`). */
    placementInfo: createPlacementInfo(),
    /** The packed pages a compaction renumbered (`renumberClusterPages`). */
    renumberPages: (r: Renumbering) => renumberClusterPages(state, flags, journal, r),
    rebuild: () => rebuildInstances(state),
    /** `packedPages` grew by the pages of the roots `added`, from `first` on (`addClusterPages`). */
    addPages: (first: number, added: readonly AddedRoot[], joins: RootJoins) =>
      addClusterPages(state, slotWords, first, added, joins),
  }
  return state
}

/** A root that joined, as the residency reads it: the pages of its primitive, one array shared by
 *  every placement of it. */
type AddedRoot = { readonly pages: readonly PageRec[] }
/** What the session says of the roots that join: whether the `i`-th is in a slot of the cut — an HLOD
 *  actor out of one has its pages named as it takes one (`./clusterResidency.ts`, `followSeats`) —,
 *  and whether a page was given up for good (`../residency/queue.ts`, `refused`). */
type RootJoins = { seated(i: number): boolean; refused(rec: PageRec): boolean }

/** What a join and a compaction read and move of the clusters' state. */
type Counted = {
  readonly instances: PackedInstances
  touchPage(page: number): void
  residentPages(): { pages: ArrayLike<number>; count: number }
  recordOf(page: number): PageRec | undefined
  candidateCount: number
  casterCount: number
}

/** The packed pages grew from `first` on by those of the roots `added`, in their order: `state` names
 *  each page the pass has something to read of — one whose address holds a pool slot, or given up for
 *  good —, once a primitive whatever its placements. Any other page of a root that joins holds no
 *  flag, no slot and no record, and its address names it as its bytes arrive
 *  (`PackedInstances.eachPrimitive`): nothing is owed of it. O(pages of the primitives + placements),
 *  where every page of every placement was named (#1606). */
function addClusterPages(
  state: Counted,
  slotWords: (address: string) => number,
  first: number,
  added: readonly AddedRoot[],
  { seated, refused }: RootJoins,
) {
  state.instances.add()
  const named = new Set<number>()
  let base = first
  for (let i = 0; i < added.length; base += added[i++].pages.length) {
    const { pages } = added[i],
      own = state.instances.own(base)
    if (!pages.length || named.has(own) || !seated(i)) continue
    named.add(own)
    pages.forEach((rec, offset) => {
      if (slotWords(pageAddress(rec)) >= 0 || refused(rec)) state.touchPage(own + offset)
    })
  }
  countCandidates(state)
}

/** The clusters the cut and the shadow maps may draw, counted anew: each resident page once a
 *  placement of its primitive, as the placements moved. O(resident pages of the primitives). */
function countCandidates(state: Counted) {
  const { pages, count } = state.residentPages()
  state.candidateCount = state.casterCount = 0
  for (let i = 0; i < count; i++) {
    const rec = state.recordOf(pages[i])
    if (rec) countResident(state, pages[i], rec, 1)
  }
}

/** The roots a compaction kept are in their list, their bases written: their pages are indexed
 *  again, and the clusters that may be drawn counted anew, the copies let go left out. */
function rebuildInstances(state: Counted) {
  state.instances.rebuild()
  countCandidates(state)
}

/** Page `page`, of record `rec`, counted in or out (`step`) among the clusters the cut and the
 *  shadow maps may draw, once a placement: a blended cluster draws in the blend pass, and casts
 *  where the maps draw it (`castsIntoMaps`). */
export function countResident(
  state: Pick<Counted, 'instances' | 'candidateCount' | 'casterCount'>,
  page: number,
  rec: PageRec,
  step: number,
) {
  const placed = step * state.instances.placed(page)
  if (!rec.transparent) state.candidateCount += placed
  if (castsIntoMaps(rec)) state.casterCount += placed
}

/** The packed pages a compaction renumbered (`../../placement/ranks/compactSession.ts`): their
 *  residency `flags` and the pages the `journal` noted follow them, each to the least rank of the
 *  placements of its primitive that stay, which names it from now on. */
function renumberClusterPages(
  { instances }: Counted,
  flags: ReturnType<typeof createClusterPageState>,
  journal: ReturnType<typeof createClusterJournal>,
  r: Renumbering,
) {
  const of = (old: number) => {
    let now = -1
    instances.placed(old, (page) => (now = r.of(page)) >= 0)
    return now
  }
  flags.renumber({ ...r, of })
  journal.renumber({ ...r, of })
}
