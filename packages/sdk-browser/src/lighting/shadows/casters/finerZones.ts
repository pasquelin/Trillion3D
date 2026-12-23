/**
 * THE ZONES THE PLACEMENTS OF A LARGE SHARE ARE KEPT IN, from one arrival of a finer group to the next
 * (`shadowsFollowFiner`, `finerBoxes.ts`): a forest's trees by the cells of a grid (`placementZones.ts`),
 * `ZONES` at most. An arrival reads the zones, never the placements.
 *
 * A placement is read when its share is first zoned, `VISITS` a frame. The ones that changed since — the
 * roots' journal names them (`rootWritten`: a world, a parked flag, a mark, a reach) —, or joined, are read
 * at the next arrival, each once, `VISITS` a frame beside those: a thing that moves on every frame
 * costs the journal's walk, and holds back no first reading. An arrival is told once all are read.
 *
 * A placement that leaves a place leaves its zone as wide as it was: the share is read whole again once
 * as many were read again as it holds, once `VISITS` changed between two arrivals, or where the journal
 * names no one placement. A share with no caster in the scene keeps no zone, and is not read again.
 */
import { rootCasts } from '../pagedShadow/frame/pagedShadowCasters.ts'
import { worldStretch } from '../../../geometry/selection/rootWorld.ts'
import { ANY_RANK, rootsRevision, writtenRank } from '../../../geometry/selection/rootsRevision.ts'
import type { FinerShare } from '../../../geometry/dag/finerPages.ts'
import type { ClusterRoot, PageRec } from '../../../geometry/selection/types.ts'
import { createPlacementZones, placementZonesBytes, type PlacementZones } from './placementZones.ts'

/** The zones a share is kept in at most, and the placements past which it is: fewer are read one by one. */
export const ZONES = 1024
/** The placements read a frame at most for each of three things, all shares together: the first
 *  readings, the placements that changed, the small shares (`shadowsFollowFiner`). */
export const VISITS = 1024

type Roots = readonly ClusterRoot<PageRec>[]

/** A model's local box: its middle, which its placements are zoned by, and how long it is. */
export function pivotOf({ localBox: b }: Pick<ClusterRoot<PageRec>, 'localBox'>) {
  if (!b) return { middle: [0, 0, 0], size: 0 }
  return {
    middle: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2],
    size: Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]),
  }
}

/** Placement `w` entered in `zones`, where it casts into the maps. */
export function zonePlacement(
  zones: PlacementZones,
  roots: Roots,
  w: number,
  { middle, size }: ReturnType<typeof pivotOf>,
) {
  if (!rootCasts(roots, w)) return
  const root = roots[w],
    stretch = worldStretch(root)
  zones.enter(root.world.elements, middle, stretch, root.reach ?? 0, size * stretch)
}

/** A share's zones and how far its placements are read. */
interface ShareZones {
  readonly pivot: ReturnType<typeof pivotOf>
  /** None where no placement read casts. */
  zones: PlacementZones | undefined
  /** The next placement to read, -1 once all are; the last of the share's known, and how many. */
  at: number
  last: number
  placements: number
  /** The placements that changed or joined, not read yet; past `VISITS`, all are `stale`. */
  readonly changed: Set<number>
  /** All are to be read again. That reading was asked by the one before. */
  stale: boolean
  again: boolean
  /** The placements read again since the last whole reading. */
  reread: number
}

/** The placements a frame may still read. */
interface Reading {
  roots: Roots
  first: number
  changed: number
}

/** Placement `w` of the share of `kept` changed. */
function note(kept: ShareZones, w: number) {
  if (kept.stale) return
  if (kept.changed.size < VISITS) kept.changed.add(w)
  else kept.stale = !kept.changed.has(w)
}

/** The placements that joined `share` since it was last seen. */
function follow(kept: ShareZones, share: FinerShare) {
  for (let w = share.last; w !== kept.last && !kept.stale; w = share.before(w)) note(kept, w)
  kept.last = share.last
  kept.placements = share.placements
}

function read({ roots }: Reading, kept: ShareZones, w: number) {
  zonePlacement((kept.zones ??= createPlacementZones(ZONES)), roots, w, kept.pivot)
}

/** The placements of `share` read from its last down, all again where they are stale; whether all are.
 *  A reading that ends stale asks another, and one only: a placement that never rests has its pages
 *  drawn again by its moves. */
function readAll(reading: Reading, kept: ShareZones, share: FinerShare) {
  if (kept.at < 0) {
    if (!kept.stale) return true
    kept.zones?.settled()
    kept.changed.clear()
    kept.at = share.last
    kept.stale = false
    kept.reread = 0
  }
  for (; kept.at >= 0 && reading.first > 0; reading.first--) {
    read(reading, kept, kept.at)
    kept.at = share.before(kept.at)
  }
  if (kept.at >= 0) return false
  kept.again = kept.stale && !kept.again
  return !kept.again
}

/** The placements of the share that changed read again; whether the frame could read them all. */
function readChanged(reading: Reading, kept: ShareZones) {
  const { changed } = kept
  if (changed.size > reading.changed) return false
  reading.changed -= changed.size
  kept.reread += changed.size
  for (const w of changed) read(reading, kept, w)
  changed.clear()
  if (kept.reread > kept.placements) kept.stale = true
  return true
}

/** The zones of `share`, none of its placements read. */
const unread = ({ first, last, placements }: FinerShare, roots: Roots): ShareZones => ({
  ...{ pivot: pivotOf(roots[first]), zones: undefined, at: -1, last, placements },
  ...{ changed: new Set(), stale: true, again: false, reread: 0 },
})

/** The zones of a share none of whose placements casts. */
const NONE = /* @__PURE__ */ createPlacementZones(0)

/** The zones of the large shares of `finer`, a cut's finer pages (`firstOf`: the share a placement reads). */
export function createFinerZones(finer: { firstOf(w: number): number }) {
  /** The zones by the share's first placement. */
  const shares = new Map<number, ShareZones>(),
    reading: Reading = { roots: [], first: VISITS, changed: VISITS }
  let revision = rootsRevision()
  return {
    /** A frame starts, an arrival waiting or not: what the journal names since the last one. */
    follow() {
      reading.first = reading.changed = VISITS
      const from = revision
      revision = rootsRevision()
      if (!shares.size) return
      for (let write = from; write < revision; write++) {
        const w = writtenRank(write)
        if (w === ANY_RANK) {
          for (const kept of shares.values()) kept.stale = true
          return
        }
        const kept = shares.get(finer.firstOf(w))
        if (kept) note(kept, w)
      }
    },
    /** The zones of `share`, once all its placements are read; undefined while some are not. */
    of(share: FinerShare, roots: Roots): PlacementZones | undefined {
      const kept = shares.get(share.first) ?? unread(share, roots)
      shares.set(share.first, kept)
      reading.roots = roots
      follow(kept, share)
      if (!readAll(reading, kept, share) || !readChanged(reading, kept)) return undefined
      if (!kept.zones?.count()) kept.zones = undefined
      return kept.zones ?? NONE
    },
    get hostBytes() {
      let bytes = 0
      for (const { zones } of shares.values()) if (zones) bytes += placementZonesBytes(ZONES)
      return bytes
    },
  }
}

export type FinerZones = ReturnType<typeof createFinerZones>
