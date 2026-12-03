// An oracle: the surface atlas's placements as they read the roots as a whole by text keys, before
// #983 — the whole read, the ranks, the lists the polls walk, their poll of them all and the
// sync —, over the engine's own parts, as the change left them: a placement's hold, poll, tell and
// release, the polls of what is due and the lookups, and the reading of what a sync polls, whose
// one change — an empty journal of surfaces left as it is, not emptied — changes nothing it reads.
// Read by `rereadPlay.fixture.ts`.
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { keyAt, keyOf } from '../distanceField/objectTrackerHead.fixture.ts'
import { hardwareRayTracing } from '../rays/hardwareRayTracing.ts'
import {
  createPolls,
  emptyPlacementState,
  hold,
  imprintsOf,
  lookupsOf,
  pollEntry,
  release,
  type ImprintRoot,
  type PlacementState,
} from './placements.ts'
import { createReading } from './placementsReading.ts'

function resync(state: PlacementState, cache: SurfaceAtlas, roots: readonly ImprintRoot[]) {
  state.version++
  const wanted = new Map<
    string,
    { root: ImprintRoot; imprints: MeshImprints; roots: ImprintRoot[] }
  >()
  for (const root of roots) {
    if (root.retired) continue
    const own = imprintsOf(state, root)
    if (!own) continue
    const key = keyOf(own, root)
    const same = wanted.get(key)
    if (same) same.roots.push(root)
    else wanted.set(key, { root, imprints: own, roots: [root] })
  }
  for (const entry of [...state.held]) {
    const key = keyAt(entry.imprints, entry.root, entry.world)
    const same = wanted.get(key)
    if (!same || same.imprints !== entry.imprints) release(state, cache, entry)
    else {
      entry.root = same.root
      entry.roots = same.roots
      entry.version = NaN
      wanted.delete(key)
    }
  }
  for (const { root, imprints: own, roots: sharing } of wanted.values())
    hold(state, root, sharing, own)
}

function poll(state: PlacementState, cache: SurfaceAtlas, channelsOf: (rank: number) => number) {
  const hardware = hardwareRayTracing()
  for (const entry of state.held) pollEntry(state, cache, entry, hardware, channelsOf)
  state.polled = state.held.size
}

function createRanker() {
  const ranks = new Map<TrackedRoot, number>()
  let ranked: readonly TrackedRoot[] | undefined
  let rankedCount = -1
  const rankOf = (root: TrackedRoot | undefined, roots: readonly TrackedRoot[]) => {
    if (ranked !== roots || rankedCount !== roots.length) {
      ranks.clear()
      roots.forEach((each, rank) => ranks.set(each, each.standsFor ?? rank))
      ranked = roots
      rankedCount = roots.length
    }
    return (root && ranks.get(root)) ?? -1
  }
  return Object.assign(rankOf, { forget: () => void (ranked = undefined) })
}

/** The placements as they stood: their sync, their counts and their lookups. */
export function createHeadPlacements(imprints: readonly MeshImprints[]) {
  const state = emptyPlacementState(imprints)
  const reading = createReading()
  const rankOfRoot = createRanker()
  const polls = createPolls(
    state,
    reading,
    rankOfRoot,
    (cache, channelsOf) => poll(state, cache, channelsOf),
    () => [...state.held],
  )
  const relist = (
    cache: SurfaceAtlas,
    roots: readonly TrackedRoot[],
    epoch: number,
    runtimeImprints: boolean,
  ) => {
    const reread =
      reading.changed(roots, epoch) || runtimeImprints !== state.runtimeImprints || state.stale
    if (!reread) return false
    state.runtimeImprints = runtimeImprints
    state.stale = false
    resync(state, cache, roots)
    rankOfRoot.forget()
    for (const entry of state.held) entry.rank = rankOfRoot(entry.root, roots)
    polls.stale(roots)
    return true
  }
  return {
    state,
    sync(
      cache: SurfaceAtlas,
      roots: readonly TrackedRoot[],
      epoch: number,
      channelsOfRank: (rank: number) => number,
      runtimeImprints: boolean,
      channelsRevision: number,
    ) {
      const reread = relist(cache, roots, epoch, runtimeImprints)
      polls.due(cache, channelsOfRank, reread, channelsRevision)
    },
    dispose: reading.dispose,
    ...lookupsOf(state, rankOfRoot),
  }
}
