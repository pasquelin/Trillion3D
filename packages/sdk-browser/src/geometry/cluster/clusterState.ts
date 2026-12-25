import type { PageRec } from '../selection/types.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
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
const pageFlagsOf = (packedPages: PageList, slotWords: (address: string) => number) =>
  createClusterPageState(
    createPageCatalogue(packedPages).recordOf,
    () => packedPages.length,
    slotWords,
  )

/**
 * The residency of the clusters the cut draws: which packed page is in its pool slot and has its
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
  const journal = createClusterJournal(),
    rewritten = new Set<PageRec>()
  const flags = pageFlagsOf(packedPages, slotWords)
  // Each member by name, never a spread: a spread reads an accessor once and keeps that value.
  const state = {
    /** Pages named by the cache and those whose residency flag just flipped (`./journal.ts`). */
    residencyChanges: journal.residencyChanges,
    noteResidencyChange: journal.noteResidencyChange,
    clearResidencyChanges: journal.clearResidencyChanges,
    touched: journal.touched,
    touchPage: journal.touchPage,
    touchRevision: journal.touchRevision,
    watchTouched: journal.watchTouched,
    clearTouched: journal.clearTouched,
    /** The records whose own words moved while their page stayed in its slot (`rewritePage`). */
    rewritten,
    /** Record `rec` of page `page` reads otherwise: its cluster record is written again, alone. */
    rewritePage(page: number, rec: PageRec) {
      rewritten.add(rec)
      journal.touchPage(page)
    },
    instances,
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
    /**
     * Age of what the cluster records hold of the surfaces: advanced when a surface's record or the
     * atlases' headers changed since (`../../frame/render/render.ts`), the records of every resident
     * cluster are written again.
     */
    infoEpoch: 1,
    /** The opaque pages the cut may draw: resident, and their records written. */
    candidateCount: 0,
    /** The pages the shadow maps may draw: resident, their records written (`castsIntoMaps`). */
    casterCount: 0,
    /** The surfaces the opaque clusters whose records are written wear (`./surfaces.ts`): those the
     *  visibility buffer shades; a frosted blended record, written for the shadow maps, is not counted. */
    surfaces: createResidentSurfaces(),
    /** The placements' records, which a cluster is decoded with (`./placementInfo.ts`). */
    placementInfo: createPlacementInfo(),
    /** The packed pages a compaction renumbered (`renumberClusterPages`). */
    renumberPages: (r: Renumbering) => renumberClusterPages(flags, journal, r),
    /** `packedPages` grew from `first` on (`addClusterPages`). */
    addPages(first: number) {
      state.instances.add()
      for (let page = first; page < packedPages.length; page++) state.touchPage(page)
    },
  }
  return state
}

/** The packed pages a compaction renumbered (`../../placement/ranks/compactSession.ts`): their
 *  residency `flags` and the pages the `journal` noted follow them. */
function renumberClusterPages(
  flags: ReturnType<typeof createClusterPageState>,
  journal: ReturnType<typeof createClusterJournal>,
  r: Renumbering,
) {
  flags.renumber(r)
  journal.renumber(r)
}
